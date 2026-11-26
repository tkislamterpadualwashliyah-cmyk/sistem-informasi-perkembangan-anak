import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { KelasType } from '../../types';

interface LoginViewProps {
  isOpen: boolean;
  onClose: () => void;
}

export const LoginView: React.FC<LoginViewProps> = ({ isOpen, onClose }) => {
  const { login, register } = useApp();
  const [mode, setMode] = useState<'login' | 'register'>('login');

  // Login state
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  // Register state
  const [regNama, setRegNama] = useState('');
  const [regRole, setRegRole] = useState<'OrangTua' | 'Guru'>('OrangTua');
  const [regKelas, setRegKelas] = useState<KelasType>('Kelas A');
  const [regNoHp, setRegNoHp] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regPassword, setRegPassword] = useState('');

  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const switchMode = (next: 'login' | 'register') => {
    setMode(next);
    setError('');
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!username.trim() || !password) {
      setError('Mohon isi username dan password.');
      return;
    }
    setSubmitting(true);
    const res = await login(username.trim(), password);
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error || 'Username atau password tidak sesuai.');
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanUser = regUsername.trim().toLowerCase();
    if (!regNama.trim()) {
      setError('Mohon isi nama lengkap Anda.');
      return;
    }
    if (!/^[a-z0-9._-]{3,32}$/.test(cleanUser)) {
      setError('Username 3–32 karakter: huruf kecil, angka, titik, garis bawah, atau strip.');
      return;
    }
    if (regPassword.length < 6) {
      setError('Password minimal 6 karakter.');
      return;
    }

    setSubmitting(true);
    const res = await register({
      username: cleanUser,
      password: regPassword,
      nama_lengkap: regNama.trim(),
      role: regRole,
      no_hp: regNoHp.trim(),
      kelas_ampu: regRole === 'Guru' ? regKelas : undefined,
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error || 'Gagal membuat akun. Coba username lain.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0f2c1c]/60 backdrop-blur-[2px] overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dialog-masuk-judul"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="w-full max-w-[480px] rounded-[26px] bg-[#fffdf7] text-[#1d2b21] p-6 shadow-2xl border border-[#d9d5c0] animate-[naik_.25s_both] my-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h2 id="dialog-masuk-judul" className="text-xl text-[#0f4527] m-0">
              {mode === 'login' ? 'Masuk ke buku laporan' : 'Buat akun baru'}
            </h2>
            <p className="text-xs text-[#55665a] mt-0.5 m-0">
              {mode === 'login'
                ? 'Gunakan akun Guru, Orang Tua, atau Admin sekolah.'
                : 'Daftar langsung sebagai Orang Tua atau Guru kelas.'}
            </p>
          </div>

          <div className="tab-bar" role="tablist" aria-label="Pilih masuk atau daftar">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => switchMode('login')}
              className={`tab-btn ${mode === 'login' ? 'aktif' : ''}`}
            >
              Masuk
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => switchMode('register')}
              className={`tab-btn ${mode === 'register' ? 'aktif' : ''}`}
            >
              Buat Akun
            </button>
          </div>
        </div>

        {mode === 'login' ? (
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <label className="block">
              <span className="block font-extrabold text-sm mb-1 text-[#1d2b21]">Username</span>
              <input
                type="text"
                required
                autoComplete="username"
                autoCapitalize="none"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Masukkan username akun"
                className="isian-kontrol"
              />
            </label>

            <label className="block">
              <span className="block font-extrabold text-sm mb-1 text-[#1d2b21]">Password</span>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password"
                className="isian-kontrol"
              />
            </label>

            {error && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-[#f8dcd6] border border-[#a33a25]/40 text-xs font-semibold text-[#a33a25]"
              >
                {error}
              </div>
            )}

            <p className="text-[11px] text-[#55665a] bg-[#fbf6e7] border border-[#d9d5c0] rounded-xl px-3 py-2 leading-relaxed m-0">
              Baru pertama kali menyiapkan sekolah? Operator dapat masuk dengan{' '}
              <strong className="text-[#0f4527]">admin</strong> /{' '}
              <strong className="text-[#0f4527]">admin</strong> lalu segera mengganti password &amp; menghubungkan Google Sheets.
            </p>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="tbl polos"
              >
                Batal
              </button>
              <button type="submit" disabled={submitting} className="tbl">
                {submitting ? 'Memeriksa akun...' : 'Masuk'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
            <div>
              <span className="block font-extrabold text-xs mb-1.5 text-[#1d2b21]">Daftar sebagai</span>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Pilih peran akun">
                <button
                  type="button"
                  role="radio"
                  aria-checked={regRole === 'OrangTua'}
                  onClick={() => setRegRole('OrangTua')}
                  className={`min-h-[44px] px-3 rounded-[14px] border-2 text-xs font-bold cursor-pointer transition-colors ${
                    regRole === 'OrangTua'
                      ? 'bg-[#176238] border-[#176238] text-white cap-pop'
                      : 'bg-white border-[#d9d5c0] text-[#1d2b21] hover:border-[#176238]'
                  }`}
                >
                  Orang Tua / Wali
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={regRole === 'Guru'}
                  onClick={() => setRegRole('Guru')}
                  className={`min-h-[44px] px-3 rounded-[14px] border-2 text-xs font-bold cursor-pointer transition-colors ${
                    regRole === 'Guru'
                      ? 'bg-[#176238] border-[#176238] text-white cap-pop'
                      : 'bg-white border-[#d9d5c0] text-[#1d2b21] hover:border-[#176238]'
                  }`}
                >
                  Guru Kelas
                </button>
              </div>
            </div>

            <label className="block">
              <span className="block font-extrabold text-xs mb-1 text-[#1d2b21]">Nama lengkap</span>
              <input
                type="text"
                required
                value={regNama}
                onChange={(e) => setRegNama(e.target.value)}
                placeholder={regRole === 'Guru' ? 'Contoh: Ustadzah Fatimah' : 'Contoh: Bunda Aisyah'}
                className="isian-kontrol"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="block font-extrabold text-xs mb-1 text-[#1d2b21]">Username</span>
                <input
                  type="text"
                  required
                  autoCapitalize="none"
                  value={regUsername}
                  onChange={(e) => setRegUsername(e.target.value)}
                  placeholder="bunda_aisyah"
                  className="isian-kontrol"
                />
              </label>

              <label className="block">
                <span className="block font-extrabold text-xs mb-1 text-[#1d2b21]">
                  Password (min. 6 karakter)
                </span>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="Minimal 6 huruf/angka"
                  className="isian-kontrol"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {regRole === 'Guru' && (
                <label className="block">
                  <span className="block font-extrabold text-xs mb-1 text-[#1d2b21]">Kelas ampu</span>
                  <select
                    value={regKelas}
                    onChange={(e) => setRegKelas(e.target.value as KelasType)}
                    className="isian-kontrol"
                  >
                    <option value="Kelas A">Kelas A</option>
                    <option value="Kelas B">Kelas B</option>
                  </select>
                </label>
              )}

              <label className={`block ${regRole !== 'Guru' ? 'sm:col-span-2' : ''}`}>
                <span className="block font-extrabold text-xs mb-1 text-[#1d2b21]">
                  No. WhatsApp (opsional)
                </span>
                <input
                  type="tel"
                  value={regNoHp}
                  onChange={(e) => setRegNoHp(e.target.value)}
                  placeholder="0812..."
                  className="isian-kontrol"
                />
              </label>
            </div>

            {regRole === 'OrangTua' && (
              <p className="text-[11px] text-[#55665a] bg-[#dcebd2]/45 border border-[#c2d7b4] rounded-xl px-3 py-2 m-0">
                Setelah mendaftar, Admin sekolah akan menghubungkan akun Anda ke data ananda di menu Siswa &amp; akun.
              </p>
            )}

            {error && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-[#f8dcd6] border border-[#a33a25]/40 text-xs font-semibold text-[#a33a25]"
              >
                {error}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="tbl polos"
              >
                Batal
              </button>
              <button type="submit" disabled={submitting} className="tbl">
                {submitting ? 'Membuat akun...' : 'Buat akun & masuk'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
