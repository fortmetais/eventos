import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { api } from "../lib/api";
import { Field, Loading, Notice, PageHeading } from "../components/ui";
import {
  localDestination,
  pendingInvitation,
  rememberInvitation,
} from "../lib/navigation";
import "./ParticipantPages.css";

export function NewPassword() {
  const auth = useAuth();
  const [params] = useSearchParams();
  const candidate = localDestination(params.get("next")) ?? pendingInvitation();
  const requested =
    candidate && !/^\/nova-senha\/?(?:[?#]|$)/.test(candidate)
      ? candidate
      : null;
  const destination = requested ?? "/meu-perfil";
  const loginPath = `/entrar?next=${encodeURIComponent(`/nova-senha?next=${encodeURIComponent(destination)}`)}`;
  useEffect(() => {
    rememberInvitation(requested);
  }, [requested]);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);
  const requiredChange = auth.access?.passwordChangeRequired === true;
  const signInPath = `/entrar?modo=senha&next=${encodeURIComponent(destination)}`;
  const saving = useRef(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving.current || auth.loading) return;
    setError("");
    if (!auth.session || !auth.client) {
      setError(
        "Entre com e-mail e senha ou abra o link de recuperação para definir sua senha.",
      );
      return;
    }
    if (password.length < 12) {
      setError("Use uma senha com pelo menos 12 caracteres.");
      return;
    }
    if (password !== confirmation) {
      setError("As senhas precisam ser iguais.");
      return;
    }
    saving.current = true;
    setBusy(true);
    try {
      if (requiredChange) {
        await api("/me/first-password", { method: "POST", body: { password } });
      } else {
        const result = await auth.client.auth.updateUser({ password });
        if (result.error) {
          setError(
            "Não foi possível salvar a senha. Confira os requisitos ou solicite um novo link de recuperação.",
          );
          return;
        }
      }
      setPassword("");
      setConfirmation("");
      await auth.logout().catch(() => {});
      setComplete(true);
    } catch (cause) {
      const accessPending =
        requiredChange &&
        typeof cause === "object" &&
        cause !== null &&
        "code" in cause &&
        cause.code === "TEMPORARY_ACCESS_IN_PROGRESS";
      setError(
        accessPending
          ? "A liberação de acesso ainda precisa ser concluída ou conferida pela administração. Aguarde antes de trocar a senha."
          : "Não foi possível salvar a senha. Confira sua conexão e tente novamente.",
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  if (auth.loading) return <Loading />;
  if (complete)
    return (
      <div className="auth-shell participant-page">
        <PageHeading title="Senha atualizada" />
        <section className="panel">
          <Notice kind="success">
            Senha atualizada. Entre novamente com sua nova senha para continuar.
          </Notice>
          <Link className="button primary full" to={signInPath}>
            Entrar com a nova senha
          </Link>
        </section>
      </div>
    );
  return (
    <div className="auth-shell participant-page">
      <PageHeading title="Definir nova senha">
        {requiredChange
          ? "Antes de continuar, substitua a senha temporária por uma senha pessoal com pelo menos 12 caracteres."
          : "Escolha uma senha com pelo menos 12 caracteres para os próximos acessos."}
      </PageHeading>
      {!auth.session || !auth.client ? (
        <section className="panel">
          <Notice kind="info">
            Entre com e-mail e senha ou abra o link de recuperação para definir
            sua senha.
          </Notice>
          <Link className="button primary full" to={loginPath}>
            Entrar para definir senha
          </Link>
        </section>
      ) : (
        <form className="panel" onSubmit={submit}>
          {error && <Notice>{error}</Notice>}
          <Field label="Nova senha">
            <input
              type="password"
              required
              minLength={12}
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={busy}
            />
          </Field>
          <Field label="Confirmar nova senha">
            <input
              type="password"
              required
              minLength={12}
              autoComplete="new-password"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              disabled={busy}
            />
          </Field>
          <button className="button primary full" disabled={busy}>
            {busy ? "Salvando senha…" : "Salvar senha"}
          </button>
        </form>
      )}
      <Link className="back-link" to={destination}>
        {requested?.startsWith("/convite/")
          ? "Voltar ao convite"
          : "Ir para minha área"}
      </Link>
    </div>
  );
}
