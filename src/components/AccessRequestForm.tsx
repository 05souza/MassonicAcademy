import { useEffect, useId, useRef, useState, type FormEvent } from 'react';

export default function AccessRequestForm({ endpoint }: { endpoint?: string }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');
  const formId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const confirmation = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (open) nameField.current?.focus();
  }, [open]);

  useEffect(() => {
    if (open && status === 'sent') confirmation.current?.focus();
  }, [open, status]);

  function closeForm() {
    setOpen(false);
    toggle.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!endpoint || status !== 'idle') return;
    const fields = new FormData(event.currentTarget);
    setError('');
    setStatus('sending');
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: String(fields.get('name') ?? '').trim(),
          email: String(fields.get('email') ?? '').trim(),
          website: fields.get('website'),
        }),
      });
      if (response.ok && (await response.json()).ok === true) {
        setStatus('sent');
        return;
      }
      if (response.status === 429) {
        setError('Já houve muitos pedidos de acesso. Tente novamente mais tarde.');
      } else if (response.status === 400) {
        setError('Confira seu nome e e-mail e tente novamente.');
      } else {
        setError('Não foi possível enviar o pedido agora. Tente novamente em instantes.');
      }
    } catch {
      setError('Não foi possível enviar o pedido agora. Tente novamente em instantes.');
    }
    setStatus('idle');
  }

  return (
    <div
      className="space-y-3 text-sm text-[#b8c9d4]"
      onKeyDown={event => {
        if (open && event.key === 'Escape') closeForm();
      }}
    >
      <button
        ref={toggle}
        type="button"
        aria-expanded={open}
        aria-controls={open ? formId : undefined}
        className="min-h-11 w-full rounded-xl border border-[#E9C349]/35 px-3 py-2 font-semibold text-[#E9C349] hover:bg-[#E9C349]/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E9C349]"
        onClick={() => open ? closeForm() : setOpen(true)}
      >
        {open ? 'Fechar solicitação' : 'Solicitar acesso ou ajuda com a senha'}
      </button>

      {open && (
        <div id={formId} className="rounded-xl border border-[#1c2c36] bg-[#05151e] p-4">
          {status === 'sent' ? (
            <p ref={confirmation} role="status" tabIndex={-1}>Solicitação enviada. A administração vai analisar o pedido e contatar você pelo e-mail informado.</p>
          ) : (
            <form onSubmit={submit} className="space-y-3">
              <h2 className="font-bold text-[#d4e5f2]">Solicitar acesso</h2>
              <label className="block">
                Nome completo
                <input
                  ref={nameField}
                  name="name"
                  autoComplete="name"
                  required
                  minLength={2}
                  maxLength={120}
                  className="mt-1 w-full rounded-lg border border-[#375061] bg-[#0c1d27] px-3 py-2 text-[#d4e5f2]"
                />
              </label>
              <label className="block">
                E-mail que você usa
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={254}
                  className="mt-1 w-full rounded-lg border border-[#375061] bg-[#0c1d27] px-3 py-2 text-[#d4e5f2]"
                />
              </label>
              <div hidden aria-hidden="true">
                <input name="website" tabIndex={-1} autoComplete="off" />
              </div>
              {!endpoint && <p>O envio de solicitações está indisponível neste ambiente.</p>}
              {error && <p role="alert" className="text-rose-300">{error}</p>}
              <button
                type="submit"
                disabled={!endpoint || status === 'sending'}
                className="w-full rounded-lg bg-[#E9C349] px-4 py-2 font-bold text-[#241a00] disabled:opacity-50"
              >
                {status === 'sending' ? 'Enviando…' : 'Enviar solicitação'}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
