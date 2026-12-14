import { useEffect, useRef, useState, type FormEvent } from "react";
import { Navigate, useNavigate, useSearchParams, Link } from "react-router-dom";
import { Mail, ArrowRight, ShieldCheck } from "lucide-react";
import { useAuth } from "../lib/auth";
import { api } from "../lib/api";
import { organizationPath } from "../lib/organization-address";
import { Field, Notice, PageHeading } from "../components/ui";
import {
  clearPendingInvitation,
  localDestination,
  loginDestination,
  pendingInvitation,
  rememberInvitation,
} from "../lib/navigation";
import "./ParticipantPages.css";

type LoginMode = "password" | "signup" | "recovery";

const modeCopy = {
  password: {
    title: "Vamos caminhar juntos",
    description: "Acesse suas inscrições ou organize os próximos eventos.",
    action: "Entrar",
  },
  signup: {
    title: "Criar conta com senha",
    description:
      "Use o e-mail do convite e crie uma senha para acessar a organização.",
    action: "Criar conta e aceitar convite",
  },
  recovery: {
    title: "Recuperar acesso",
    description: "Enviaremos as instruções de recuperação.",
    action: "Enviar instruções",
  },
} satisfies Record<
  LoginMode,
  { title: string; description: string; action: string }
>;

const emailRetryKey = "fac:auth-email-retry-at";
const invitationPath = /^\/convite\/([A-Za-z0-9_-]{43})$/;
const emailLimitMessage =
  "O serviço de recuperação atingiu o limite de envio. Aguarde antes de tentar novamente.";
const accessLimitMessage =
  "Muitas tentativas de acesso. Aguarde antes de tentar novamente.";
const signupLimitMessage =
  "Muitas tentativas de cadastro. Aguarde antes de tentar novamente.";
const signupErrorMessage =
  "Não foi possível criar a conta. Confira os dados. Se já tem uma conta, entre ou use Esqueci minha senha.";

function savedEmailRetry() {
  try {
    const deadline = Number(sessionStorage.getItem(emailRetryKey));
    return Number.isFinite(deadline) ? deadline : 0;
  } catch {
    return 0;
  }
}

function rateLimited(error: unknown) {
  if (typeof error !== "object" || error === null) return false;
  return (
    ("status" in error && error.status === 429) ||
    ("code" in error &&
      (error.code === "over_email_send_rate_limit" ||
        error.code === "over_request_rate_limit"))
  );
}

function signupFailure(error: unknown) {
  if (rateLimited(error)) return signupLimitMessage;
  if (typeof error === "object" && error && "status" in error) {
    if (error.status === 410)
      return "O convite expirou, foi usado ou é inválido. Peça um novo à organização.";
    if (error.status === 403) return "Use o e-mail que recebeu o convite.";
  }
  return signupErrorMessage;
}

export function Login() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [mode, setMode] = useState<LoginMode>("password");
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [retryAt, setRetryAt] = useState(savedEmailRetry);
  const [now, setNow] = useState(Date.now);
  const submitting = useRef(false);
  const requested = localDestination(params.get("next")) ?? pendingInvitation();
  const invitationToken = requested?.match(invitationPath)?.[1];
  const activeMode = mode === "signup" && !invitationToken ? "password" : mode;
  const signup = activeMode === "signup";
  const recovery = activeMode === "recovery";
  const retrySeconds = Math.max(0, Math.ceil((retryAt - now) / 1000));

  useEffect(() => {
    rememberInvitation(requested);
  }, [requested]);

  useEffect(() => {
    if (retryAt <= Date.now()) return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= retryAt) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryAt]);

  function pauseEmailRequests() {
    const current = Date.now();
    const deadline = current + 60_000;
    setNow(current);
    setRetryAt(deadline);
    try {
      sessionStorage.setItem(emailRetryKey, String(deadline));
    } catch {
      // The in-memory pause still applies when storage is unavailable.
    }
  }

  function changeMode(next: LoginMode) {
    setMode(next);
    setPassword("");
    setConfirmation("");
    setError("");
    setInfo("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (
      !auth.client ||
      auth.loading ||
      submitting.current ||
      (recovery && retryAt > Date.now())
    )
      return;

    const normalizedEmail = email.trim().toLowerCase();
    setError("");
    setInfo("");
    if (signup && password.length < 12) {
      setError("Use uma senha com pelo menos 12 caracteres.");
      return;
    }
    if (signup && password !== confirmation) {
      setError("As senhas não coincidem. Confira os dois campos.");
      return;
    }

    submitting.current = true;
    setBusy(true);
    let signupSubmitted = false;
    try {
      if (recovery) {
        const callback = new URL("/nova-senha", window.location.origin);
        if (requested) callback.searchParams.set("next", requested);
        const { error: recoveryError } =
          await auth.client.auth.resetPasswordForEmail(normalizedEmail, {
            redirectTo: callback.toString(),
          });
        if (recoveryError) throw recoveryError;
        pauseEmailRequests();
        setInfo(
          "Se houver uma conta para este e-mail, você receberá as instruções.",
        );
        return;
      }

      if (signup && invitationToken) {
        const created = await api<{ email: string; organizationId?: string }>(
          "/public/accounts",
          {
            method: "POST",
            body: { email: normalizedEmail, password, invitationToken },
          },
        );
        signupSubmitted = true;
        if (created.organizationId) {
          clearPendingInvitation();
          setMode("password");
          navigate(
            `/entrar?${new URLSearchParams({ next: organizationPath(created.organizationId) })}`,
            { replace: true },
          );
        }
      }

      const { error: signInError } = await auth.client.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });
      if (signInError) throw signInError;
      setPassword("");
      setConfirmation("");
    } catch (cause) {
      if (recovery) {
        if (rateLimited(cause)) {
          pauseEmailRequests();
          setError(emailLimitMessage);
        } else {
          setError("Não foi possível enviar a recuperação. Tente novamente.");
        }
      } else if (signup && !signupSubmitted) {
        setError(signupFailure(cause));
      } else {
        if (signupSubmitted) changeMode("password");
        setError(
          rateLimited(cause)
            ? accessLimitMessage
            : "Confira seu e-mail e sua senha ou use Esqueci minha senha.",
        );
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  if (
    !busy &&
    !recovery &&
    auth.session &&
    !auth.loading &&
    auth.access &&
    !auth.error
  )
    return <Navigate replace to={loginDestination(auth.access, requested)} />;

  const copy = modeCopy[activeMode];
  const waitingToRetry = recovery && retrySeconds > 0;

  return (
    <div className="auth-shell participant-page">
      <div className="auth-icon">
        <Mail size={30} aria-hidden="true" />
      </div>
      <PageHeading eyebrow="BEM-VINDO AO FAC" title={copy.title}>
        {copy.description}
      </PageHeading>
      <form className="panel" onSubmit={submit}>
        {error && <Notice>{error}</Notice>}
        {info && <Notice kind="success">{info}</Notice>}
        {auth.sessionExpired && (
          <Notice kind="info">
            {auth.sessionNotice ||
              "Sua sessão expirou. Entre novamente para continuar."}
          </Notice>
        )}
        {!auth.loading && !auth.client && (
          <Notice>O acesso ainda está sendo preparado. Volte em breve.</Notice>
        )}
        {auth.error && <Notice>{auth.error}</Notice>}
        <Field label="Seu e-mail" required>
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            disabled={busy}
          />
        </Field>
        {!recovery && (
          <Field
            label={signup ? "Criar senha" : "Senha"}
            hint={signup ? "Use pelo menos 12 caracteres." : undefined}
            required
          >
            <input
              type="password"
              autoComplete={signup ? "new-password" : "current-password"}
              minLength={signup ? 12 : undefined}
              disabled={busy}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </Field>
        )}
        {signup && (
          <Field label="Confirmar senha" required>
            <input
              type="password"
              autoComplete="new-password"
              minLength={12}
              required
              disabled={busy}
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
            />
          </Field>
        )}
        <button
          disabled={busy || auth.loading || !auth.client || waitingToRetry}
          className="button primary full"
        >
          {busy
            ? "Aguarde…"
            : waitingToRetry
              ? "Solicitar novamente em " + retrySeconds + " s"
              : copy.action}
          <ArrowRight size={17} aria-hidden="true" />
        </button>
        {activeMode === "password" ? (
          <>
            {invitationToken && (
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() => changeMode("signup")}
              >
                Criar conta com senha
              </button>
            )}
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => changeMode("recovery")}
            >
              Esqueci minha senha
            </button>
          </>
        ) : (
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => changeMode("password")}
          >
            {signup ? "Já tenho conta" : "Voltar ao login"}
          </button>
        )}
        <p className="safe-note">
          <ShieldCheck size={16} aria-hidden="true" /> Inscrever-se em um evento
          não exige criar uma conta.
        </p>
      </form>
      <Link className="back-link" to="/eventos">
        Voltar para os eventos
      </Link>
    </div>
  );
}
export { NewPassword } from "./NewPassword";
