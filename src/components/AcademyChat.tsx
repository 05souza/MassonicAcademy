import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { MessageCircle, Send, X } from 'lucide-react';

type Message = { role: 'student' | 'academy'; text: string };
type ChatProps = {
  endpoint: string;
  user: User | null;
  onSignIn: () => void;
};

export default function AcademyChat({ endpoint, user, onSignIn }: ChatProps) {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const launcher = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const conversation = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) closeButton.current?.focus();
  }, [open]);

  useEffect(() => {
    const thread = conversation.current;
    if (open && thread) thread.scrollTop = thread.scrollHeight;
  }, [open, messages, pending, error]);

  function closeChat() {
    setOpen(false);
    launcher.current?.focus();
  }

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = question.trim();
    if (!user || !text || pending) return;

    setMessages(previous => [...previous, { role: 'student', text }]);
    setQuestion('');
    setError('');
    setPending(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: text }),
      });
      if (response.status === 401 || response.status === 403) {
        setError('Sua conta ainda não tem acesso ao chat. Fale com a administração.');
        setQuestion(previous => previous || text);
        return;
      }
      if (!response.ok) throw new Error('Falha no chat');
      const result = await response.json();
      if (typeof result.answer !== 'string' || !result.answer.trim()) throw new Error('Resposta vazia');
      setMessages(previous => [...previous, { role: 'academy', text: result.answer }]);
    } catch {
      setError('Não foi possível responder agora. Tente novamente em instantes.');
      setQuestion(previous => previous || text);
    } finally {
      setPending(false);
    }
  }

  return (
    <div
      className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-4 z-[45] sm:right-6"
      onKeyDown={event => {
        if (open && event.key === 'Escape') {
          event.stopPropagation();
          closeChat();
        }
      }}
    >
      {open && (
        <section
          id="academy-chat-panel"
          role="dialog"
          aria-labelledby="academy-chat-title"
          className="absolute bottom-full right-0 mb-3 flex h-[min(34rem,calc(100dvh-10rem))] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-[#375061] bg-[#05151e] shadow-2xl shadow-black/60"
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-[#E9C349]/25 bg-[#11212b] px-4 py-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#E9C349] text-[#241a00]" aria-hidden="true">
              <MessageCircle className="size-5" />
            </span>
            <h2 id="academy-chat-title" className="flex-1 text-sm font-bold text-[#f4e5ac]">Perguntar à Academia</h2>
            <button
              ref={closeButton}
              type="button"
              aria-label="Fechar chat"
              onClick={closeChat}
              className="grid size-9 shrink-0 place-items-center rounded-full text-[#d4e5f2] hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-[#E9C349]"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </header>

          <div
            ref={conversation}
            role="log"
            aria-label="Conversa"
            className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-4 text-sm leading-relaxed"
          >
            {user ? (
              <>
                <p className="max-w-[88%] self-start rounded-2xl rounded-tl-sm bg-[#11212b] px-3 py-2.5">
                  Olá! Como posso ajudar nos seus estudos?
                </p>
                {messages.map((message, index) => (
                  <p
                    key={index}
                    className={message.role === 'student'
                      ? 'max-w-[88%] self-end whitespace-pre-wrap break-words rounded-2xl rounded-tr-sm bg-[#E9C349] px-3 py-2.5 text-[#241a00]'
                      : 'max-w-[88%] self-start whitespace-pre-wrap break-words rounded-2xl rounded-tl-sm bg-[#11212b] px-3 py-2.5'}
                  >
                    <span className="sr-only">{message.role === 'student' ? 'Você: ' : 'Academia: '}</span>
                    {message.text}
                  </p>
                ))}
                {pending && <p role="status" className="text-xs text-[#b8c9d4]">Buscando resposta…</p>}
                {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
              </>
            ) : (
              <p className="max-w-[88%] self-start rounded-2xl rounded-tl-sm bg-[#11212b] px-3 py-2.5">
                Entre com sua senha do Firebase para conversar com a Academia.
              </p>
            )}
          </div>

          {user ? (
            <form onSubmit={ask} className="flex shrink-0 items-end gap-2 border-t border-[#1c2c36] bg-[#0c1d27] p-3">
              <label htmlFor="academy-question" className="sr-only">Sua pergunta</label>
              <textarea
                id="academy-question"
                className="min-w-0 flex-1 resize-none rounded-xl border border-[#375061] bg-[#05151e] px-3 py-2 text-base leading-5 placeholder:text-[#8fa7b6] focus-visible:outline-2 focus-visible:outline-[#E9C349]"
                placeholder="Digite sua pergunta"
                value={question}
                onChange={event => setQuestion(event.target.value)}
                maxLength={500}
                rows={2}
                required
              />
              <button
                type="submit"
                aria-disabled={pending || !question.trim()}
                aria-label="Enviar pergunta"
                className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#E9C349] text-[#241a00] hover:bg-[#ffe088] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E9C349] aria-disabled:opacity-50"
              >
                <Send className="size-4" aria-hidden="true" />
              </button>
            </form>
          ) : (
            <div className="shrink-0 border-t border-[#1c2c36] bg-[#0c1d27] p-3">
              <button
                type="button"
                onClick={onSignIn}
                className="w-full rounded-xl bg-[#E9C349] px-4 py-2.5 text-sm font-semibold text-[#241a00] hover:bg-[#ffe088]"
              >
                Entrar para usar o chat
              </button>
            </div>
          )}
        </section>
      )}

      <button
        ref={launcher}
        type="button"
        aria-label={open ? 'Fechar chat da Academia' : 'Abrir chat da Academia'}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? 'academy-chat-panel' : undefined}
        onClick={() => open ? closeChat() : setOpen(true)}
        className="grid size-14 place-items-center rounded-full bg-[#E9C349] text-[#241a00] shadow-lg shadow-black/40 transition-colors hover:bg-[#ffe088] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#E9C349]"
      >
        {open ? <X className="size-6" aria-hidden="true" /> : <MessageCircle className="size-6" aria-hidden="true" />}
      </button>
    </div>
  );
}
