import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { Copy, Maximize2, MessageCircle, Minimize2, Send, X } from 'lucide-react';

type Message = { role: 'student' | 'academy'; text: string };
type ChatProps = {
  endpoint: string;
  user: User;
};

export default function AcademyChat({ endpoint, user }: ChatProps) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<{ index: number; success: boolean } | null>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const conversation = useRef<HTMLDivElement>(null);
  const latestMessage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      closeButton.current?.focus();
    } else if (restoreFocus.current) {
      restoreFocus.current = false;
      launcher.current?.focus();
    }
  }, [open]);

  useEffect(() => {
    const thread = conversation.current;
    if (!open || !thread) return;
    const reply = latestMessage.current;
    if (!pending && !error && messages.at(-1)?.role === 'academy' && reply) {
      thread.scrollTop += reply.getBoundingClientRect().top - thread.getBoundingClientRect().top - 12;
    } else {
      thread.scrollTop = thread.scrollHeight;
    }
  }, [open, messages, pending, error]);

  async function copyAnswer(text: string, index: number) {
    try {
      await navigator.clipboard.writeText(text);
      setCopyFeedback({ index, success: true });
    } catch {
      setCopyFeedback({ index, success: false });
    }
  }

  function closeChat() {
    restoreFocus.current = true;
    setOpen(false);
    setExpanded(false);
  }

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = question.trim();
    if (!text || pending) return;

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
          className={
            'flex flex-col overflow-hidden rounded-2xl border border-[#375061] bg-[#05151e] shadow-2xl shadow-black/60 ' +
            (expanded
              ? 'fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] top-[max(0.75rem,env(safe-area-inset-top))] sm:left-auto sm:right-6 sm:w-[min(54rem,calc(100vw-3rem))]'
              : 'absolute bottom-full right-0 mb-3 h-[min(31rem,calc(100dvh-10rem))] w-[min(24rem,calc(100vw-2rem))]')
          }
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-[#E9C349]/25 bg-[#11212b] px-4 py-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#E9C349] text-[#241a00]" aria-hidden="true">
              <MessageCircle className="size-5" />
            </span>
            <h2 id="academy-chat-title" className="flex-1 text-sm font-bold text-[#f4e5ac]">Perguntar à Academia</h2>
            <button
              type="button"
              aria-label={expanded ? 'Recolher chat' : 'Expandir chat'}
              title={expanded ? 'Recolher chat' : 'Expandir chat'}
              onClick={() => setExpanded(previous => !previous)}
              className="grid size-9 shrink-0 place-items-center rounded-full text-[#d4e5f2] hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-[#E9C349]"
            >
              {expanded
                ? <Minimize2 className="size-5" aria-hidden="true" />
                : <Maximize2 className="size-5" aria-hidden="true" />}
            </button>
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
            <p className="max-w-[88%] self-start rounded-2xl rounded-tl-sm bg-[#11212b] px-3 py-2.5">
              Olá! Como posso ajudar nos seus estudos?
            </p>
            {messages.map((message, index) => (
              <div
                key={index}
                ref={index === messages.length - 1 ? latestMessage : undefined}
                data-message-role={message.role}
                className={message.role === 'student'
                  ? 'max-w-[88%] self-end break-words rounded-2xl rounded-tr-sm bg-[#E9C349] px-3 py-2.5 text-[#241a00]'
                  : 'max-w-[88%] self-start break-words rounded-2xl rounded-tl-sm bg-[#11212b] px-3 py-2.5'}
              >
                <p className="whitespace-pre-wrap">
                  <span className="sr-only">{message.role === 'student' ? 'Você: ' : 'Academia: '}</span>
                  {message.text}
                </p>
                {message.role === 'academy' && (
                  <>
                    <button
                      type="button"
                      onClick={() => copyAnswer(message.text, index)}
                      className="mt-1 inline-flex min-h-11 items-center gap-1.5 rounded px-1 text-xs font-semibold text-[#E9C349] hover:underline focus-visible:outline-2 focus-visible:outline-[#E9C349]"
                    >
                      <Copy className="size-4" aria-hidden="true" />
                      Copiar resposta
                    </button>
                    {copyFeedback?.index === index && (
                      <p role="status" className="text-xs text-[#b8c9d4]">
                        {copyFeedback.success ? 'Resposta copiada.' : 'Não foi possível copiar. Selecione o texto para copiar.'}
                      </p>
                    )}
                  </>
                )}
              </div>
            ))}
            {pending && <p role="status" className="text-xs text-[#b8c9d4]">Buscando resposta…</p>}
            {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
          </div>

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
        className={'size-14 place-items-center rounded-full bg-[#E9C349] text-[#241a00] shadow-lg shadow-black/40 transition-colors hover:bg-[#ffe088] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#E9C349] ' +
          (open && expanded ? 'hidden' : 'grid')}
      >
        {open ? <X className="size-6" aria-hidden="true" /> : <MessageCircle className="size-6" aria-hidden="true" />}
      </button>
    </div>
  );
}
