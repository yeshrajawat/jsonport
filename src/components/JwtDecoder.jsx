import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ShieldCheck,
  ShieldAlert,
  ShieldQuestion,
  Upload,
  Copy,
  Trash2,
  Key,
  Lock,
  Clock,
  AlertTriangle,
  Info,
  Loader2,
} from "lucide-react";
import {
  decodeJwt,
  deriveTokenStatus,
  formatUnixTime,
  formatRelative,
  extractScopes,
  extractWids,
  claimToText,
  claimToList,
  CLAIM_DESCRIPTIONS,
  TIME_CLAIMS,
} from "../utils/jwtDecoder";
import { keyKindFor, verifyJwt, signHmacJwt } from "../utils/jwtVerify";

/* ---------- Sample token ----------
 * Built when "Sample" is clicked, so its times are relative to now (never
 * already expired), and signed with SAMPLE_SECRET so it verifies.
 */
const SAMPLE_SECRET = "jsonport-demo-secret";

async function buildSampleToken() {
  const now = Math.floor(Date.now() / 1000);
  return signHmacJwt(
    { alg: "HS256", typ: "JWT" },
    {
      sub: "1234567890",
      name: "John Doe",
      email: "john.doe@example.com",
      roles: ["user", "admin"],
      scope: "api:read api:write",
      iss: "https://auth.example.com",
      aud: "my-api",
      iat: now,
      nbf: now,
      exp: now + 60 * 60,
    },
    SAMPLE_SECRET,
  );
}

/* ---------- Colours (theme variables, see index.css) ---------- */

const SEGMENT_COLORS = ["var(--jwt-header)", "var(--jwt-payload)", "var(--jwt-signature)"];
const soft = (color, pct = 12) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;

/** Display name of the signing function for the "Verify signature" formula. */
function signingFunctionName(alg) {
  if (typeof alg !== "string") return "SIGN";
  const bits = alg.slice(2);
  switch (alg.slice(0, 2)) {
    case "HS":
      return `HMACSHA${bits}`;
    case "RS":
      return `RSASHA${bits}`;
    case "PS":
      return `RSAPSSSHA${bits}`;
    case "ES":
      return `ECDSASHA${bits}`;
    default:
      return alg === "EdDSA" ? "Ed25519" : alg;
  }
}

/* ---------- Hooks ---------- */

/** Current time in seconds, refreshed every second while `active`. */
function useNow(active) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    if (!active) return undefined;
    const tick = () => setNow(Math.floor(Date.now() / 1000));
    // Catch up at once: `now` may date from when the page opened, which would
    // make a fresh token look "not valid yet" until the first tick.
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [active]);
  return now;
}

/* ---------- Small UI primitives ---------- */

function CopyButton({ getValue, label = "Copy" }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    try {
      const v = getValue();
      if (!v) return;
      await navigator.clipboard.writeText(v);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      /* clipboard denied — silently ignore */
    }
  };
  return (
    <button
      onClick={handleCopy}
      className="flex items-center gap-1 px-2 py-1 text-[10px] font-medium normal-case tracking-normal rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] hover:bg-[var(--bg-tertiary)] transition-all cursor-pointer"
      title={label}
    >
      <Copy size={11} />
      {copied ? "Copied" : label}
    </button>
  );
}

function Pill({ children, color = "var(--accent)" }) {
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold font-mono break-all"
      style={{ background: soft(color), color, border: `1px solid ${soft(color, 35)}` }}
    >
      {children}
    </span>
  );
}

function PillList({ items, color, empty = "N/A" }) {
  if (items.length === 0) return <span className="opacity-50">{empty}</span>;
  return (
    <div className="flex flex-wrap gap-1 justify-end">
      {items.map((item, i) => (
        <Pill key={`${i}-${item}`} color={color}>
          {item}
        </Pill>
      ))}
    </div>
  );
}

function Row({ label, children }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 text-xs border-b border-[var(--border-color)] last:border-b-0">
      <span className="opacity-60 flex-shrink-0">{label}</span>
      <span className="text-right min-w-0 break-words">{children}</span>
    </div>
  );
}

/** A labelled panel; `color` tints the title like the matching token segment. */
function Section({ title, subtitle, color, actions, children }) {
  return (
    <section className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-[var(--border-color)]">
        <h3 className="text-[11px] font-bold uppercase tracking-wider" style={{ color }}>
          {title}
          {subtitle && <span className="ml-1 font-medium opacity-60 text-[var(--text-muted)]">{subtitle}</span>}
        </h3>
        <div className="flex items-center gap-2">{actions}</div>
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

function ColoredJson({ text, color, placeholder }) {
  if (!text) return <p className="text-xs italic text-[var(--text-muted)]">{placeholder}</p>;
  return (
    <pre className="m-0 text-[13px] leading-6 font-mono whitespace-pre-wrap break-all" style={{ color }}>
      {text}
    </pre>
  );
}

/* ---------- Encoded token input (coloured by segment) ---------- */

/**
 * A textarea with transparent text laid over a <pre> that shows the same text
 * coloured per segment (header.payload.signature). Both use identical font,
 * padding and wrapping so the colours line up with the caret.
 */
function EncodedTokenInput({ value, onChange }) {
  const backdropRef = useRef(null);
  const syncScroll = (e) => {
    if (backdropRef.current) backdropRef.current.scrollTop = e.target.scrollTop;
  };

  const parts = value.split(".");
  const shared =
    "p-4 m-0 font-mono text-[13px] leading-6 whitespace-pre-wrap break-all [scrollbar-gutter:stable]";

  return (
    <div className="relative rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] focus-within:ring-2 focus-within:ring-[var(--accent)] transition-shadow">
      <pre
        ref={backdropRef}
        aria-hidden="true"
        className={`${shared} absolute inset-0 overflow-hidden pointer-events-none`}
      >
        {parts.map((part, i) => (
          <React.Fragment key={i}>
            {i > 0 && <span className="text-[var(--text-main)]">.</span>}
            <span style={{ color: SEGMENT_COLORS[i] ?? "var(--text-muted)" }}>{part}</span>
          </React.Fragment>
        ))}
        {/* keeps the backdrop as tall as the textarea when the text ends with a newline */}
        {"\n"}
      </pre>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onScroll={syncScroll}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        aria-label="Encoded JWT"
        placeholder="Paste a token here, e.g. eyJhbGciOi…  (a “Bearer ” prefix or quotes are fine)"
        className={`${shared} relative block w-full h-80 overflow-y-auto resize-y bg-transparent text-transparent caret-[var(--text-main)] outline-none placeholder:text-[var(--text-muted)]`}
      />
    </div>
  );
}

/* ---------- Verification banner ---------- */

const VERIFY_LOOK = {
  verified: { icon: ShieldCheck, color: "var(--success)", title: "Signature verified" },
  invalid: { icon: ShieldAlert, color: "var(--danger)", title: "Invalid signature" },
  error: { icon: ShieldAlert, color: "var(--danger)", title: "Could not verify" },
  unsigned: { icon: ShieldAlert, color: "var(--warning)", title: "Unsigned token" },
  "needs-key": { icon: ShieldQuestion, color: "var(--text-muted)", title: "Signature not verified" },
  checking: { icon: Loader2, color: "var(--text-muted)", title: "Checking signature…" },
};

function VerifyBanner({ result }) {
  const look = VERIFY_LOOK[result.status];
  if (!look) return null;
  const Icon = look.icon;
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-lg px-4 py-3 text-sm"
      style={{ background: soft(look.color, 10), border: `1px solid ${soft(look.color, 35)}` }}
    >
      <Icon
        size={18}
        className={`flex-shrink-0 mt-0.5 ${result.status === "checking" ? "animate-spin" : ""}`}
        style={{ color: look.color }}
      />
      <div>
        <div className="font-semibold" style={{ color: look.color }}>
          {look.title}
        </div>
        {result.message && result.status !== "verified" && (
          <div className="text-xs opacity-80 mt-0.5">{result.message}</div>
        )}
      </div>
    </div>
  );
}

/* ---------- Main component ---------- */

export default function JwtDecoder() {
  const [input, setInput] = useState("");
  const [secret, setSecret] = useState("");
  const [secretIsBase64, setSecretIsBase64] = useState(false);
  const [publicKey, setPublicKey] = useState("");
  const [payloadView, setPayloadView] = useState("json"); // "json" | "claims"
  // Last verification result, tagged with the inputs it was computed for
  const [verification, setVerification] = useState({ inputs: null, result: null });
  const fileInputRef = useRef(null);

  const decoded = useMemo(() => decodeJwt(input), [input]);
  const { header, payload } = decoded;
  const hasInput = input.trim().length > 0;

  // The payload can be any JSON value; only objects carry claims
  const claims = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : null;
  const hasTimes = !!claims && ["exp", "nbf", "iat"].some((k) => k in claims);
  const now = useNow(hasTimes);
  const status = useMemo(() => deriveTokenStatus(payload, now), [payload, now]);

  /* ---------- Signature verification (async, WebCrypto) ---------- */

  const alg = header?.alg;
  const keyKind = keyKindFor(alg);
  const canVerify = !!header && decoded.parts.length === 3;
  const verifyInputs = canVerify
    ? JSON.stringify([decoded.token, secret, secretIsBase64, publicKey])
    : null;

  useEffect(() => {
    if (!verifyInputs) return undefined;
    let cancelled = false;
    verifyJwt({
      parts: decoded.parts,
      alg,
      kid: header?.kid,
      secret,
      secretIsBase64,
      publicKey,
    }).then((result) => {
      if (!cancelled) setVerification({ inputs: verifyInputs, result });
    });
    return () => {
      cancelled = true;
    };
    // verifyInputs captures every value used here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verifyInputs]);

  const verifyResult = !canVerify
    ? { status: "idle" }
    : verification.inputs === verifyInputs
      ? verification.result
      : { status: "checking", message: "" };

  /* ---------- Handlers ---------- */

  const handleUpload = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => setInput(String(e.target.result || ""));
    reader.readAsText(file);
    event.target.value = "";
  };

  const handleLoadSample = async () => {
    setInput(await buildSampleToken());
    setSecret(SAMPLE_SECRET);
    setSecretIsBase64(false);
  };

  const handleClear = () => {
    setInput("");
    setSecret("");
    setPublicKey("");
  };

  /* ---------- Derived display values ---------- */

  const headerText = header ? JSON.stringify(header, null, 2) : decoded.headerText;
  const payloadText = payload !== null ? JSON.stringify(payload, null, 2) : decoded.payloadText;
  const showErrors = hasInput && decoded.errors.length > 0;

  const statusLook = {
    active: { color: "var(--success)", icon: ShieldCheck, label: "Not expired" },
    expired: { color: "var(--danger)", icon: AlertTriangle, label: "Expired" },
    "not-yet-valid": { color: "var(--warning)", icon: Clock, label: "Not valid yet" },
    inactive: { color: "var(--text-muted)", icon: AlertTriangle, label: "Inactive" },
    unknown: { color: "var(--text-muted)", icon: Info, label: "Unknown" },
  }[status.state];

  const timeRow = (name, label) => {
    const v = payload?.[name];
    if (v === undefined) return <Row label={label}>N/A</Row>;
    return (
      <Row label={label}>
        <span className="block">{formatUnixTime(v)}</span>
        {typeof v === "number" && (
          <span className="block text-[10px] opacity-60">{formatRelative(v, now)}</span>
        )}
      </Row>
    );
  };

  /* ---------- Render ---------- */

  return (
    <div className="flex flex-col h-full w-full overflow-y-auto bg-[var(--bg-primary)] text-[var(--text-main)]">
      {/* Title + toolbar */}
      <div className="px-6 pt-5 pb-3 border-b border-[var(--border-color)] flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <span
              className="w-9 h-9 rounded-lg flex items-center justify-center"
              style={{ background: soft("var(--accent)"), color: "var(--accent-icon)" }}
            >
              <ShieldCheck size={20} />
            </span>
            <h1 className="text-2xl font-bold">JWT Decoder</h1>
          </div>
          <p className="text-xs opacity-60 flex items-center gap-1.5">
            <Lock size={11} />
            Decoding and verification run in your browser. Tokens and keys are never sent anywhere.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            accept=".jwt,.txt,application/jwt,text/plain"
            onChange={handleUpload}
          />
          <button
            className="flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--bg-secondary)] border border-[var(--border-color)] hover:bg-[var(--bg-tertiary)] transition-all cursor-pointer"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={14} /> Load from file
          </button>
          <button
            className="flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium text-white bg-[var(--accent)] hover:opacity-90 transition-all cursor-pointer"
            onClick={handleLoadSample}
          >
            <Key size={14} /> Sample
          </button>
          <button
            className="flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--bg-secondary)] border border-[var(--border-color)] hover:bg-[var(--bg-tertiary)] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            onClick={() => navigator.clipboard.writeText(decoded.token).catch(() => {})}
            disabled={!decoded.token}
          >
            <Copy size={14} /> Copy token
          </button>
          <button
            className="flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--danger-muted)] text-[var(--danger)] hover:bg-[var(--danger-strong)] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            onClick={handleClear}
            disabled={!hasInput}
          >
            <Trash2 size={14} /> Clear
          </button>
        </div>
      </div>

      {/* Two columns: Encoded | Decoded */}
      <div className="px-6 py-5 grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* ---------- Encoded ---------- */}
        <div className="flex flex-col gap-4 min-w-0">
          <div className="flex items-baseline justify-between">
            <h2 className="text-lg font-bold">Encoded</h2>
            <span className="text-[11px] opacity-60">Paste a token</span>
          </div>

          <EncodedTokenInput value={input} onChange={setInput} />

          {hasInput && decoded.notes.length > 0 && (
            <ul className="text-[11px] text-[var(--text-muted)] space-y-0.5 -mt-2">
              {decoded.notes.map((n) => (
                <li key={n}>• {n}</li>
              ))}
            </ul>
          )}

          {showErrors && (
            <ul className="text-xs text-[var(--danger)] bg-[var(--danger-soft)] border border-[var(--danger-border)] rounded-md px-3 py-2 space-y-1">
              {decoded.errors.map((e) => (
                <li key={e} className="flex items-start gap-2">
                  <AlertTriangle size={13} className="mt-0.5 flex-shrink-0" /> {e}
                </li>
              ))}
            </ul>
          )}

          <VerifyBanner result={verifyResult} />

          {claims && (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {/* Token status */}
              <Section title="Token status">
                <div className="flex items-center gap-3 mb-3">
                  <span
                    className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0"
                    style={{ background: soft(statusLook.color, 15), color: statusLook.color }}
                  >
                    <statusLook.icon size={18} />
                  </span>
                  <div>
                    <div className="text-sm font-bold" style={{ color: statusLook.color }}>
                      {statusLook.label}
                    </div>
                    <div className="text-[11px] opacity-70">{status.message}</div>
                  </div>
                </div>
                {status.warnings.length > 0 && (
                  <ul className="mb-3 text-[11px] text-[var(--warning)] bg-[var(--warning-soft)] border border-[var(--warning-border)] rounded-md px-2 py-1.5 space-y-0.5">
                    {status.warnings.map((w) => (
                      <li key={w}>⚠ {w}</li>
                    ))}
                  </ul>
                )}
                {timeRow("iat", "Issued at (iat)")}
                {timeRow("nbf", "Not before (nbf)")}
                {timeRow("exp", "Expires (exp)")}
              </Section>

              {/* Summary */}
              <Section title="Summary">
                <Row label="Algorithm">{claimToText(header?.alg) || "N/A"}</Row>
                <Row label="Type">{claimToText(header?.typ) || "N/A"}</Row>
                {header?.kid !== undefined && <Row label="Key ID (kid)">{claimToText(header.kid)}</Row>}
                <Row label="Issuer (iss)">{claimToText(payload.iss) || "N/A"}</Row>
                <Row label="Subject (sub)">
                  <span className="font-mono">{claimToText(payload.sub) || "N/A"}</span>
                </Row>
                <Row label="Audience (aud)">
                  <PillList items={claimToList(payload.aud)} color="var(--jwt-payload)" />
                </Row>
                <Row label="Roles">
                  <PillList items={claimToList(payload.roles)} />
                </Row>
                <Row label="Scopes">
                  <PillList items={extractScopes(payload)} color="var(--jwt-signature)" />
                </Row>
                {extractWids(payload).length > 0 && (
                  <Row label="WIDs">
                    <PillList items={extractWids(payload)} />
                  </Row>
                )}
                {payload.jti !== undefined && <Row label="JWT ID (jti)">{claimToText(payload.jti)}</Row>}
              </Section>
            </div>
          )}
        </div>

        {/* ---------- Decoded ---------- */}
        <div className="flex flex-col gap-4 min-w-0">
          <div className="flex items-baseline justify-between">
            <h2 className="text-lg font-bold">Decoded</h2>
            <span className="text-[11px] opacity-60">Updates as you type</span>
          </div>

          <Section
            title="Header:"
            subtitle="algorithm & token type"
            color="var(--jwt-header)"
            actions={<CopyButton getValue={() => headerText} />}
          >
            <ColoredJson text={headerText} color="var(--jwt-header)" placeholder="The decoded header appears here." />
          </Section>

          <Section
            title="Payload:"
            subtitle="data"
            color="var(--jwt-payload)"
            actions={
              <>
                <div className="flex items-center rounded-md border border-[var(--border-color)] overflow-hidden text-[10px] font-medium normal-case tracking-normal">
                  {[
                    ["json", "JSON"],
                    ["claims", "Claims"],
                  ].map(([id, label]) => (
                    <button
                      key={id}
                      onClick={() => setPayloadView(id)}
                      className={`px-2 py-1 cursor-pointer transition-colors ${
                        payloadView === id
                          ? "bg-[var(--accent)] text-white"
                          : "bg-[var(--bg-primary)] hover:bg-[var(--bg-tertiary)]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <CopyButton getValue={() => payloadText} />
              </>
            }
          >
            {payloadView === "json" || !claims ? (
              <ColoredJson text={payloadText} color="var(--jwt-payload)" placeholder="The decoded payload appears here." />
            ) : (
              <table className="w-full text-xs">
                <tbody>
                  {Object.entries(payload).map(([name, value]) => (
                    <tr key={name} className="border-b border-[var(--border-color)] last:border-b-0 align-top">
                      <td className="py-1.5 pr-3 font-mono font-semibold" style={{ color: "var(--jwt-payload)" }}>
                        {name}
                      </td>
                      <td className="py-1.5 pr-3 font-mono break-all">
                        {claimToText(value)}
                        {TIME_CLAIMS.has(name) && typeof value === "number" && (
                          <span className="block font-sans text-[10px] opacity-60">
                            {formatUnixTime(value)} · {formatRelative(value, now)}
                          </span>
                        )}
                      </td>
                      <td className="py-1.5 text-[11px] opacity-60">{CLAIM_DESCRIPTIONS[name] ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>

          <Section
            title="Verify signature"
            color="var(--jwt-signature)"
            actions={decoded.signature && <CopyButton getValue={() => decoded.signature} label="Copy signature" />}
          >
            {!header ? (
              <p className="text-xs italic text-[var(--text-muted)]">
                Paste a token to verify its signature.
              </p>
            ) : keyKind === "none" || keyKind === "unsupported" ? (
              <p className="text-xs" style={{ color: "var(--jwt-signature)" }}>
                {keyKind === "none"
                  ? 'This token uses alg "none": it has no signature to verify.'
                  : alg === undefined
                    ? 'The header has no "alg", so the signature can\'t be checked.'
                    : `Algorithm "${claimToText(alg)}" is not supported for verification.`}
              </p>
            ) : (
              <div className="font-mono text-[13px] leading-6" style={{ color: "var(--jwt-signature)" }}>
                <div>{signingFunctionName(alg)}(</div>
                <div className="pl-5">
                  base64UrlEncode(header) + "." +
                  <br />
                  base64UrlEncode(payload),
                </div>
                <div className="pl-5 py-1">
                  {keyKind === "secret" ? (
                    <>
                      <input
                        type="text"
                        value={secret}
                        onChange={(e) => setSecret(e.target.value)}
                        placeholder="your secret"
                        spellCheck={false}
                        autoComplete="off"
                        aria-label="Secret"
                        className="w-full px-2 py-1.5 text-xs rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] text-[var(--text-main)] outline-none focus:ring-2 focus:ring-[var(--accent)]"
                      />
                      <label className="mt-1.5 flex items-center gap-2 font-sans text-[11px] text-[var(--text-main)] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={secretIsBase64}
                          onChange={(e) => setSecretIsBase64(e.target.checked)}
                          className="accent-[var(--accent)]"
                        />
                        Secret is base64 encoded
                      </label>
                    </>
                  ) : (
                    <textarea
                      value={publicKey}
                      onChange={(e) => setPublicKey(e.target.value)}
                      placeholder={"Public key: -----BEGIN PUBLIC KEY----- …\nor a JWK / JWKS (JSON)"}
                      spellCheck={false}
                      aria-label="Public key"
                      className="w-full h-28 px-2 py-1.5 text-[11px] leading-4 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] text-[var(--text-main)] outline-none focus:ring-2 focus:ring-[var(--accent)] resize-y"
                    />
                  )}
                </div>
                <div>)</div>
              </div>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}
