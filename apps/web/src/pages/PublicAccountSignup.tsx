import { useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Field, Notice, PageHeading } from "../components/ui";
import { api, ApiError } from "../lib/api";

export function PublicAccountSignup() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [requested, setRequested] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);

  async function requestLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      await api<void>("/public/registration-account-signup/request", {
        method: "POST",
        body: { email: email.trim() },
      });
      setRequested(true);
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.status === 429
          ? "Muitas tentativas. Aguarde alguns minutos e tente novamente."
          : cause instanceof ApiError &&
              cause.code === "REGISTRATION_SIGNUP_UNAVAILABLE"
            ? "O cadastro por e-mail está indisponível. Procure a organização."
            : "Não foi possível solicitar o link. Tente novamente em instantes.",
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="auth-shell">
      <PageHeading title="Crie sua conta FAC">
        Use o e-mail informado na sua inscrição para receber um link pessoal.
      </PageHeading>
      {requested ? (
        <section className="panel">
          <Notice kind="info">
            Se o e-mail corresponder a uma inscrição disponível, você receberá
            um link para continuar o cadastro.
          </Notice>
          <p>
            Confira sua caixa de entrada e o spam. Se precisar de ajuda, fale
            com a organização.
          </p>
          <button
            className="button outline full"
            type="button"
            onClick={() => setRequested(false)}
          >
            Conferir e-mail informado
          </button>
        </section>
      ) : (
        <form className="panel" onSubmit={requestLink}>
          {error && <Notice>{error}</Notice>}
          <Field label="E-mail da inscrição" required>
            <input
              type="email"
              name="email"
              autoComplete="email"
              autoCapitalize="none"
              maxLength={254}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              disabled={busy}
            />
          </Field>
          <button className="button primary full" type="submit" disabled={busy}>
            {busy ? "Solicitando…" : "Enviar link por e-mail"}
          </button>
        </form>
      )}
      <Link className="back-link" to="/entrar">
        Já tenho conta
      </Link>
    </div>
  );
}
