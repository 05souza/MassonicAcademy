import AccessRequestForm from './AccessRequestForm';
import { useState, type FormEvent } from 'react';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { Lock, LogIn, Shield, User } from 'lucide-react';
import { initializeFirebaseAuth } from '../firebase';
import type { AccessUser } from '../types';

interface LoginGateProps {
  onLogin: (user: AccessUser) => void;
  accessUsers: AccessUser[];
}

const productionOrigins = [
  'https://www.masonicacademy.com.br',
  'https://masonicacademy.vercel.app',
];
const accessRequestEndpoint = import.meta.env.VITE_ACADEMY_ACCESS_REQUEST_URL?.trim()
  || (productionOrigins.includes(globalThis.location?.origin ?? '')
    ? 'https://05souza.pythonanywhere.com/access-request/submit'
    : undefined);

const masterAdmin: AccessUser = {
  id: 'usr-nanda-master',
  name: 'Daniel Luciano',
  email: 'dani.nanda.lucas@gmail.com',
  userAcesso: 'daniel',
  allowedReportIds: '*',
  status: 'Ativo',
  tipoUsuario: 'admin',
  nivelAcesso: '33',
};

export default function LoginGate({ onLogin, accessUsers }: LoginGateProps) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError('');

    const login = identifier.trim().toLowerCase();
    const profiles = [masterAdmin, ...accessUsers];
    const profile = profiles.find(user => user.email?.trim().toLowerCase() === login)
      ?? profiles.find(user => user.userAcesso?.trim().toLowerCase() === login);
    const auth = initializeFirebaseAuth();
    if (!auth) {
      setError('O login está indisponível. Tente novamente em instantes.');
      return;
    }
    if (!login || !password || !profile || profile.status !== 'Ativo') {
      setError('Usuário ou senha inválidos, ou acesso indisponível.');
      return;
    }

    setPending(true);
    try {
      await signInWithEmailAndPassword(auth, profile.email.trim(), password);
      const { password: _password, ...sessionProfile } = profile;
      onLogin(sessionProfile);
    } catch {
      setError('Usuário ou senha inválidos, ou acesso indisponível.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div id="login-gate-root" className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#05151e] p-4 font-sans text-[#d4e5f2] selection:bg-[#E9C349]/40">
      <div className="login-grid-bg pointer-events-none absolute inset-0" />
      <div className="relative w-full max-w-lg space-y-6 rounded-2xl border-2 border-[#1c2c36] bg-[#0c1d27] p-6 shadow-2xl sm:p-10">
        <div className="space-y-3 text-center">
          <div className="inline-flex items-center gap-2.5 rounded-full border border-[#1c2c36] bg-[#11212b] px-4 py-2.5 font-mono text-[11px] font-black tracking-widest text-[#E9C349]">
            <Shield className="size-4 text-[#26a69a]" aria-hidden="true" /> MASONIC ACADEMY
          </div>
          <h1 className="text-2xl font-black tracking-tight sm:text-3xl">
            Portal de <span className="text-[#E9C349]">Ensino</span>
          </h1>
        </div>

        <form onSubmit={signIn} className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="login-identifier" className="block text-sm font-semibold">E-mail ou usuário de acesso</label>
            <div className="relative">
              <User className="pointer-events-none absolute left-3.5 top-3.5 size-4 text-[#26a69a]" aria-hidden="true" />
              <input
                id="login-identifier"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                required
                value={identifier}
                onChange={event => setIdentifier(event.target.value)}
                className="w-full rounded-xl border-2 border-[#1c2c36]/80 bg-[#04141d] py-3 pl-10 pr-4 text-sm focus:border-[#E9C349] focus:outline-none"
              />
            </div>
          </div>
          <div className="space-y-2">
            <label htmlFor="login-password" className="block text-sm font-semibold">Senha</label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-3.5 size-4" aria-hidden="true" />
              <input
                id="login-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={event => setPassword(event.target.value)}
                className="w-full rounded-xl border-2 border-[#1c2c36]/80 bg-[#04141d] py-3 pl-10 pr-4 text-sm focus:border-[#E9C349] focus:outline-none"
              />
            </div>
          </div>
          {error && <p role="alert" className="rounded border-l-4 border-rose-500 bg-rose-500/10 p-3 text-sm text-rose-300">{error}</p>}
          <button
            type="submit"
            disabled={pending}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#E9C349] py-3.5 text-sm font-extrabold text-[#241a00] shadow-md hover:bg-[#ffe088] disabled:opacity-50"
          >
            <LogIn className="size-4" aria-hidden="true" />
            {pending ? 'Entrando…' : 'Entrar'}
          </button>
        </form>
        {accessRequestEndpoint ? (
          <AccessRequestForm endpoint={accessRequestEndpoint} />
        ) : (
          <p className="text-sm text-[#b8c9d4]">Precisa ativar seu acesso ou redefinir a senha? Fale com a administração.</p>
        )}
      </div>
    </div>
  );
}
