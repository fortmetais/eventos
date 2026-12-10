import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import { Field, Loading, Notice, PageHeading } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { formatBrazilianPhone } from "../lib/phone";
import { date } from "../lib/types";
import "./ParticipantPages.css";

interface InvitePreview {
  email: string;
  name: string;
  profile?: { phone?: string; birthDate?: string };
}

interface InviteSignup {
  email: string;
  linked?: true;
}

interface InviteLoad {
  token: string;
  data?: InvitePreview;
  error?: string;
}

const invitationIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const missingLinkMessage =
  "Abra o link pessoal completo recebido da organização para vincular sua inscrição.";
const unavailableLinkMessage =
  "Este link expirou, foi usado ou não está disponível. Peça um novo à organização.";

function storedToken(key: string) {
  try {
    return sessionStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function saveToken(key: string, token: string) {
  try {
    if (token) sessionStorage.setItem(key, token);
    else sessionStorage.removeItem(key);
  } catch {
    // The current tab can continue using its in-memory credential.
  }
}

function invitationError(error: unknown, fallback: string) {
  if (typeof error === "object" && error && "status" in error) {
    if (error.status === 404 || error.status === 410)
      return unavailableLinkMessage;
    if (error.status === 403) return "Entre com o e-mail indicado no convite.";
    if (error.status === 429)
      return "Muitas tentativas. Aguarde antes de tentar novamente.";
  }
  return fallback;
}

function loginFor(destination: string) {
  return "/entrar?" + new URLSearchParams({ next: destination });
}

export function RegistrationAccountInvite() {
  const { invitationId } = useParams();
  if (!invitationId || !invitationIdPattern.test(invitationId))
    return (
      <div className="auth-shell participant-page">
        <PageHeading title="Vincular inscrição" />
        <Notice>{missingLinkMessage}</Notice>
      </div>
    );

  return (
    <RegistrationAccountInviteForm
      key={invitationId}
      invitationId={invitationId}
    />
  );
}

function RegistrationAccountInviteForm({
  invitationId,
}: {
  invitationId: string;
}) {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const key = "fac:registration-account-invite:" + invitationId;
  const returnPath = "/cadastro/inscricao/" + invitationId;
  const publicPath = "/public/registration-account-invitations/" + invitationId;
  const receivedToken =
    new URLSearchParams(location.hash.slice(1)).get("token") ?? "";
  const [retainedToken, setRetainedToken] = useState(() => storedToken(key));
  const token = location.hash ? receivedToken : retainedToken;
  const [load, setLoad] = useState<InviteLoad | null>(null);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [linked, setLinked] = useState(false);
  const submitting = useRef(false);
  const validToken = tokenPattern.test(token);
  const current = load?.token === token ? load : null;
  const candidate = current?.data;
  const sameAccount =
    Boolean(candidate) &&
    auth.session?.user.email?.toLowerCase() === candidate?.email.toLowerCase();

  useEffect(() => {
    if (!location.hash) return;
    const nextToken = tokenPattern.test(receivedToken) ? receivedToken : "";
    saveToken(key, nextToken);
    setRetainedToken(nextToken);
    navigate(returnPath, { replace: true });
  }, [key, location.hash, navigate, receivedToken, returnPath]);

  useEffect(() => {
    if (!validToken) return;
    const controller = new AbortController();
    api<InvitePreview>(publicPath + "/read", {
      method: "POST",
      body: { token },
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setLoad({ token, data });
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setLoad({
            token,
            error: invitationError(
              cause,
              "Não foi possível abrir o convite. Tente novamente.",
            ),
          });
      });
    return () => controller.abort();
  }, [publicPath, token, validToken]);

  function markLinked() {
    saveToken(key, "");
    setLinked(true);
  }

  async function signup(event: FormEvent) {
    event.preventDefault();
    if (!auth.client || !candidate || submitting.current || !validToken) return;
    if (password.length < 12 || password !== confirmation) {
      setError(
        "Use uma senha com pelo menos 12 caracteres e confira a confirmação.",
      );
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await api<InviteSignup>(publicPath + "/signup", {
        method: "POST",
        body: { token, password },
      });
      if (result.linked) markLinked();
      const { error: signInError } = await auth.client.auth.signInWithPassword({
        email: result.email,
        password,
      });
      if (signInError)
        setError(
          "Confira sua senha ou use Esqueci minha senha na tela de login.",
        );
      setPassword("");
      setConfirmation("");
    } catch (cause) {
      setError(
        invitationError(
          cause,
          "Não foi possível criar a conta. Confira a senha e tente novamente.",
        ),
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function accept() {
    if (!validToken || !sameAccount || !auth.access || submitting.current)
      return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      await api(
        "/me/registration-account-invitations/" + invitationId + "/accept",
        {
          method: "POST",
          body: { token },
        },
      );
      markLinked();
    } catch (cause) {
      setError(
        invitationError(
          cause,
          "Não foi possível vincular a inscrição. Tente novamente.",
        ),
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  if (linked && !busy && sameAccount && auth.access && !auth.loading)
    return <Navigate replace to="/meu-perfil" />;

  return (
    <div className="auth-shell participant-page">
      <PageHeading
        title={linked ? "Inscrição vinculada" : "Vincular inscrição"}
      />
      {linked ? (
        <section className="panel">
          <Notice kind="success">
            A inscrição está vinculada à sua conta.
          </Notice>
          {error && <Notice>{error}</Notice>}
          <Link className="button primary full" to={loginFor("/meu-perfil")}>
            Entrar na minha área
          </Link>
        </section>
      ) : !validToken ? (
        <Notice>{missingLinkMessage}</Notice>
      ) : !current || auth.loading ? (
        <Loading />
      ) : current.error ? (
        <Notice>{current.error}</Notice>
      ) : candidate ? (
        <section className="panel">
          {candidate.profile ? (
            <>
              <h2>Confira os dados da sua inscrição</h2>
              <Field label="Nome completo">
                <input value={candidate.name} readOnly />
              </Field>
              <Field label="E-mail da inscrição">
                <input type="email" value={candidate.email} readOnly />
              </Field>
              {candidate.profile.phone && (
                <Field label="Telefone da inscrição">
                  <input
                    type="tel"
                    value={formatBrazilianPhone(candidate.profile.phone)}
                    readOnly
                  />
                </Field>
              )}
              {candidate.profile.birthDate && (
                <Field label="Data de nascimento">
                  <input value={date(candidate.profile.birthDate)} readOnly />
                </Field>
              )}
              <p>Se precisar corrigir algum dado, fale com a organização.</p>
            </>
          ) : (
            <>
              <p>
                Inscrição de <strong>{candidate.name}</strong>
              </p>
              <p>
                E-mail do convite: <strong>{candidate.email}</strong>
              </p>
            </>
          )}
          {error && <Notice>{error}</Notice>}
          {auth.session && auth.access ? (
            sameAccount ? (
              <button
                className="button primary full"
                disabled={busy}
                onClick={accept}
              >
                {busy ? "Vinculando…" : "Vincular à minha conta"}
              </button>
            ) : (
              <>
                <Notice>
                  Entre com o e-mail deste convite para vincular a inscrição.
                </Notice>
                <button
                  className="button outline full"
                  onClick={() =>
                    void auth
                      .logout()
                      .catch(() =>
                        setError("Não foi possível sair. Tente novamente."),
                      )
                  }
                >
                  Sair para trocar de conta
                </button>
              </>
            )
          ) : (
            <form onSubmit={signup}>
              <Field
                label="Criar senha"
                hint="Use pelo menos 12 caracteres."
                required
              >
                <input
                  type="password"
                  minLength={12}
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={busy}
                  required
                />
              </Field>
              <Field label="Confirmar senha" required>
                <input
                  type="password"
                  minLength={12}
                  autoComplete="new-password"
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                  disabled={busy}
                  required
                />
              </Field>
              <button
                className="button primary full"
                disabled={busy || !auth.client}
              >
                {busy ? "Aguarde…" : "Criar conta e vincular inscrição"}
              </button>
              <Link className="text-button" to={loginFor(returnPath)}>
                Já tenho conta
              </Link>
            </form>
          )}
        </section>
      ) : null}
      <Link className="back-link" to="/eventos">
        Voltar para os eventos
      </Link>
    </div>
  );
}
