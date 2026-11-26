import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createServer as createViteServer } from 'vite';
import { createInitialSeedDatabase } from './src/data/seedDatabase';
import { KelasType, SchoolDatabase, User, UserRole } from './src/types';

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

interface SessionEntry {
  user: Omit<User, 'password_hash' | 'password'>;
  expiresAt: number;
}

interface SyncStatusState {
  connected: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  schoolName: string | null;
}

const sessions = new Map<string, SessionEntry>();
let syncStatus: SyncStatusState = {
  connected: false,
  lastSyncAt: null,
  lastError: null,
  schoolName: null,
};

function hashSha256(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function readDb(): SchoolDatabase {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    const seed = createInitialSeedDatabase();
    fs.writeFileSync(DB_FILE, JSON.stringify(seed, null, 2), 'utf8');
    return seed;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    return JSON.parse(raw) as SchoolDatabase;
  } catch {
    const seed = createInitialSeedDatabase();
    fs.writeFileSync(DB_FILE, JSON.stringify(seed, null, 2), 'utf8');
    return seed;
  }
}

function writeDb(db: SchoolDatabase): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
}

function getAuthenticatedSession(req: express.Request): SessionEntry | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  const entry = sessions.get(token);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    sessions.delete(token);
    return null;
  }
  return entry;
}

function isAllowedGasUrl(rawUrl?: string): boolean {
  if (!rawUrl || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'script.google.com' || parsed.hostname.endsWith('.googleusercontent.com'))
    );
  } catch {
    return false;
  }
}

async function callGasBridge(
  gasUrl: string,
  syncKey: string,
  action: string,
  payload: unknown = {}
): Promise<{ ok: boolean; data?: any; school?: string; sheets?: number; error?: string }> {
  if (!isAllowedGasUrl(gasUrl)) {
    return {
      ok: false,
      error: 'URL Web App harus menggunakan alamat resmi https://script.google.com/macros/s/.../exec',
    };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(gasUrl.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action,
        syncKey: syncKey || 'WASHLIYAH_SYNC_2026',
        payload,
      }),
      redirect: 'follow',
      signal: controller.signal,
    });
    clearTimeout(timer);
    const text = await res.text();
    const json = JSON.parse(text);
    return json;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menghubungi Google Apps Script.',
    };
  }
}

async function triggerAutoSyncToSheets(db: SchoolDatabase): Promise<void> {
  const url = db.pengaturanSekolah.gas_webapp_url;
  if (!isAllowedGasUrl(url)) return;
  const syncKey = db.pengaturanSekolah.gas_sync_key || 'WASHLIYAH_SYNC_2026';
  const res = await callGasBridge(url, syncKey, 'syncFullDb', db);
  if (res.ok) {
    syncStatus = {
      connected: true,
      lastSyncAt: new Date().toISOString(),
      lastError: null,
      schoolName: db.pengaturanSekolah.nama_sekolah,
    };
  } else {
    syncStatus = {
      ...syncStatus,
      connected: false,
      lastError: res.error || 'Gagal menyinkronkan ke Google Sheets.',
    };
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Public school identity (never expose sync keys or user hashes)
  app.get('/api/school-info', (_req, res) => {
    const db = readDb();
    const { gas_sync_key: _hidden, ...publicCfg } = db.pengaturanSekolah;
    res.json({
      ok: true,
      pengaturanSekolah: publicCfg,
      sheetsConfigured: isAllowedGasUrl(db.pengaturanSekolah.gas_webapp_url),
      syncStatus,
    });
  });

  // Direct account creation for Orang Tua & Guru (Admin created via Admin panel)
  app.post('/api/register', async (req, res) => {
    const { username, password, nama_lengkap, role, no_hp, kelas_ampu } = req.body as {
      username?: string;
      password?: string;
      nama_lengkap?: string;
      role?: UserRole;
      no_hp?: string;
      kelas_ampu?: KelasType;
    };

    const cleanUser = String(username || '').trim().toLowerCase();
    const cleanNama = String(nama_lengkap || '').trim();
    const cleanPass = String(password || '');

    if (!/^[a-z0-9._-]{3,32}$/.test(cleanUser)) {
      res.status(400).json({
        ok: false,
        error: 'Username 3–32 karakter (hanya huruf, angka, titik, garis bawah, atau tanda hubung).',
      });
      return;
    }
    if (cleanNama.length < 2) {
      res.status(400).json({ ok: false, error: 'Nama lengkap minimal 2 karakter.' });
      return;
    }
    if (cleanPass.length < 6) {
      res.status(400).json({ ok: false, error: 'Password minimal 6 karakter.' });
      return;
    }

    // Never allow privilege escalation to Admin through public registration
    const allowedRole: UserRole = role === 'Guru' ? 'Guru' : 'OrangTua';
    const db = readDb();

    if (db.users.some((u) => u.username.toLowerCase() === cleanUser)) {
      res.status(409).json({ ok: false, error: 'Username sudah dipakai, pilih username lain.' });
      return;
    }

    const newUser: User = {
      user_id: `USR-${Date.now().toString().slice(-6)}`,
      username: cleanUser,
      password_hash: hashSha256(cleanPass),
      role: allowedRole,
      nama_lengkap: cleanNama,
      no_hp: String(no_hp || '').trim(),
      kelas_ampu: allowedRole === 'Guru' ? (kelas_ampu === 'Kelas B' ? 'Kelas B' : 'Kelas A') : '',
      status_aktif: true,
    };

    db.users.push(newUser);
    writeDb(db);
    void triggerAutoSyncToSheets(db);

    const token = crypto.randomBytes(32).toString('hex');
    const safeUser: Omit<User, 'password_hash' | 'password'> = {
      user_id: newUser.user_id,
      username: newUser.username,
      role: newUser.role,
      nama_lengkap: newUser.nama_lengkap,
      no_hp: newUser.no_hp,
      kelas_ampu: newUser.kelas_ampu,
      status_aktif: newUser.status_aktif,
    };
    sessions.set(token, {
      user: safeUser,
      expiresAt: Date.now() + 1000 * 60 * 60 * 12,
    });

    res.json({ ok: true, token, user: safeUser });
  });

  // Authenticate user against SHA-256 hash stored in JSON DB
  app.post('/api/login', (req, res) => {
    const { username, password } = req.body as { username?: string; password?: string };
    if (!username || !password) {
      res.status(400).json({ ok: false, error: 'Username dan password wajib diisi.' });
      return;
    }
    const db = readDb();
    const passHash = hashSha256(String(password));
    const user = db.users.find(
      (u) =>
        u.username.toLowerCase() === String(username).trim().toLowerCase() &&
        u.password_hash === passHash &&
        u.status_aktif
    );
    if (!user) {
      res.status(401).json({ ok: false, error: 'Username atau password tidak sesuai.' });
      return;
    }

    const token = crypto.randomBytes(32).toString('hex');
    const safeUser: Omit<User, 'password_hash' | 'password'> = {
      user_id: user.user_id,
      username: user.username,
      role: user.role,
      nama_lengkap: user.nama_lengkap,
      no_hp: user.no_hp,
      kelas_ampu: user.kelas_ampu,
      status_aktif: user.status_aktif,
    };
    sessions.set(token, {
      user: safeUser,
      expiresAt: Date.now() + 1000 * 60 * 60 * 12,
    });

    res.json({ ok: true, token, user: safeUser });
  });

  app.post('/api/logout', (req, res) => {
    const auth = req.headers.authorization;
    if (auth && auth.startsWith('Bearer ')) {
      sessions.delete(auth.slice(7).trim());
    }
    res.json({ ok: true });
  });

  app.post('/api/change-password', (req, res) => {
    const session = getAuthenticatedSession(req);
    if (!session) {
      res.status(401).json({ ok: false, error: 'Silakan masuk terlebih dahulu.' });
      return;
    }
    const { lama, baru } = req.body as { lama?: string; baru?: string };
    if (!lama || !baru || String(baru).length < 6) {
      res.status(400).json({ ok: false, error: 'Password baru minimal 6 karakter.' });
      return;
    }
    const db = readDb();
    const idx = db.users.findIndex((u) => u.user_id === session.user.user_id);
    if (idx === -1) {
      res.status(404).json({ ok: false, error: 'Akun tidak ditemukan.' });
      return;
    }
    if (db.users[idx].password_hash !== hashSha256(String(lama))) {
      res.status(401).json({ ok: false, error: 'Password lama tidak sesuai.' });
      return;
    }
    db.users[idx] = { ...db.users[idx], password_hash: hashSha256(String(baru)) };
    writeDb(db);
    void triggerAutoSyncToSheets(db);

    const oldAuth = req.headers.authorization;
    if (oldAuth && oldAuth.startsWith('Bearer ')) {
      sessions.delete(oldAuth.slice(7).trim());
    }
    const newToken = crypto.randomBytes(32).toString('hex');
    sessions.set(newToken, {
      user: session.user,
      expiresAt: Date.now() + 1000 * 60 * 60 * 12,
    });
    res.json({ ok: true, token: newToken });
  });

  // Protected JSON database read
  app.get('/api/db', (req, res) => {
    const session = getAuthenticatedSession(req);
    if (!session) {
      res.status(401).json({ ok: false, error: 'Silakan masuk terlebih dahulu.' });
      return;
    }
    const db = readDb();
    const isAdmin = session.user.role === 'Admin';
    const sanitizedUsers = isAdmin
      ? db.users
      : db.users.map((u) => ({ ...u, password_hash: '' }));
    const sanitizedCfg = isAdmin
      ? db.pengaturanSekolah
      : { ...db.pengaturanSekolah, gas_sync_key: '' };
    res.json({
      ok: true,
      data: {
        ...db,
        pengaturanSekolah: sanitizedCfg,
        users: sanitizedUsers,
      },
      syncStatus,
    });
  });

  // Protected JSON database save + automatic Google Sheets sync
  app.put('/api/db', async (req, res) => {
    const session = getAuthenticatedSession(req);
    if (!session) {
      res.status(401).json({ ok: false, error: 'Silakan masuk terlebih dahulu.' });
      return;
    }
    const incoming = req.body as SchoolDatabase;
    if (!incoming || !incoming.pengaturanSekolah || !Array.isArray(incoming.siswa)) {
      res.status(400).json({ ok: false, error: 'Format data JSON tidak valid.' });
      return;
    }
    const currentDb = readDb();
    const nextDb: SchoolDatabase = {
      ...incoming,
      pengaturanSekolah:
        session.user.role === 'Admin' ? incoming.pengaturanSekolah : currentDb.pengaturanSekolah,
      users:
        session.user.role === 'Admin'
          ? incoming.users.map((u) => {
              if (u.password && u.password.trim()) {
                const { password, ...rest } = u;
                return { ...rest, password_hash: hashSha256(password) };
              }
              return u;
            })
          : currentDb.users,
    };

    writeDb(nextDb);
    void triggerAutoSyncToSheets(nextDb);
    res.json({ ok: true, syncStatus });
  });

  // Admin Google Sheets Integration Endpoints
  app.post('/api/sheets/test', async (req, res) => {
    const session = getAuthenticatedSession(req);
    if (!session || session.user.role !== 'Admin') {
      res.status(403).json({ ok: false, error: 'Hanya Admin yang dapat menguji koneksi.' });
      return;
    }
    const { url, syncKey } = req.body as { url?: string; syncKey?: string };
    const db = readDb();
    const targetUrl = url || db.pengaturanSekolah.gas_webapp_url;
    const targetKey = syncKey || db.pengaturanSekolah.gas_sync_key || 'WASHLIYAH_SYNC_2026';

    const result = await callGasBridge(targetUrl, targetKey, 'ping');
    if (result.ok) {
      syncStatus = {
        connected: true,
        lastSyncAt: new Date().toISOString(),
        lastError: null,
        schoolName: result.school || db.pengaturanSekolah.nama_sekolah,
      };
      res.json({ ok: true, result, syncStatus });
    } else {
      syncStatus = {
        ...syncStatus,
        connected: false,
        lastError: result.error || 'Koneksi gagal.',
      };
      res.status(400).json({ ok: false, error: result.error, syncStatus });
    }
  });

  app.post('/api/sheets/push', async (req, res) => {
    const session = getAuthenticatedSession(req);
    if (!session || session.user.role !== 'Admin') {
      res.status(403).json({ ok: false, error: 'Hanya Admin yang dapat mengirim data ke Sheet.' });
      return;
    }
    const db = readDb();
    const result = await callGasBridge(
      db.pengaturanSekolah.gas_webapp_url,
      db.pengaturanSekolah.gas_sync_key || 'WASHLIYAH_SYNC_2026',
      'syncFullDb',
      db
    );
    if (result.ok) {
      syncStatus = {
        connected: true,
        lastSyncAt: new Date().toISOString(),
        lastError: null,
        schoolName: db.pengaturanSekolah.nama_sekolah,
      };
      res.json({ ok: true, syncStatus });
    } else {
      res.status(400).json({ ok: false, error: result.error || 'Gagal mengirim ke Google Sheets.' });
    }
  });

  app.post('/api/sheets/pull', async (req, res) => {
    const session = getAuthenticatedSession(req);
    if (!session || session.user.role !== 'Admin') {
      res.status(403).json({ ok: false, error: 'Hanya Admin yang dapat menarik data dari Sheet.' });
      return;
    }
    const db = readDb();
    const result = await callGasBridge(
      db.pengaturanSekolah.gas_webapp_url,
      db.pengaturanSekolah.gas_sync_key || 'WASHLIYAH_SYNC_2026',
      'pullFullDb'
    );
    if (!result.ok || !result.data) {
      res.status(400).json({ ok: false, error: result.error || 'Gagal menarik data dari Google Sheets.' });
      return;
    }
    const merged: SchoolDatabase = {
      ...db,
      ...result.data,
      pengaturanSekolah: {
        ...db.pengaturanSekolah,
        ...(result.data.pengaturanSekolah || {}),
        gas_webapp_url: db.pengaturanSekolah.gas_webapp_url,
        gas_sync_key: db.pengaturanSekolah.gas_sync_key,
      },
    };
    writeDb(merged);
    syncStatus = {
      connected: true,
      lastSyncAt: new Date().toISOString(),
      lastError: null,
      schoolName: merged.pengaturanSekolah.nama_sekolah,
    };
    res.json({ ok: true, data: merged, syncStatus });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TK IT Al-Washliyah server listening on http://localhost:${PORT}`);
  });
}

startServer();
