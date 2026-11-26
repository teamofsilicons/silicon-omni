import { useEffect, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Alert } from "@teamofsilicons/silicon-ui/alert";
import { Badge } from "@teamofsilicons/silicon-ui/badge";
import { Button } from "@teamofsilicons/silicon-ui/button";
import { CopyButton } from "@teamofsilicons/silicon-ui/copy-button";
import { Dialog, DialogContent } from "@teamofsilicons/silicon-ui/dialog";
import { Input } from "@teamofsilicons/silicon-ui/input";
import { JsonViewer } from "@teamofsilicons/silicon-ui/json-viewer";
import { PasswordField } from "@teamofsilicons/silicon-ui/password-field";
import { Select } from "@teamofsilicons/silicon-ui/select";
import type {
  AuthStep,
  FormField,
  PermissionRequestParams,
  PluginActionDescriptor,
  RunActionResult,
} from "../acp";

function DynamicFields({
  fields,
  values,
  onChange,
}: {
  fields: FormField[];
  values: Record<string, string>;
  onChange: (name: string, value: string) => void;
}) {
  return (
    <>
      {fields.map((f) => {
        const val = values[f.name] ?? f.defaultValue ?? "";
        if (f.kind === "secret") {
          return (
            <PasswordField
              key={f.name}
              label={f.label}
              placeholder={f.placeholder}
              required={f.required}
              value={val}
              onChange={(e) => onChange(f.name, e.target.value)}
            />
          );
        }
        if (f.kind === "select" && f.options?.length) {
          return (
            <Select
              key={f.name}
              label={f.label}
              value={val}
              onValueChange={(v) => onChange(f.name, v)}
              options={f.options}
            />
          );
        }
        return (
          <Input
            key={f.name}
            label={f.label}
            type={f.kind === "url" ? "url" : "text"}
            placeholder={f.placeholder}
            required={f.required}
            value={val}
            onChange={(e) => onChange(f.name, e.target.value)}
          />
        );
      })}
    </>
  );
}

export function AuthWizardDialog({
  open,
  accountId,
  step,
  busy,
  onClose,
  onSubmit,
  onPoll,
  onCancel,
}: {
  open: boolean;
  accountId: string | null;
  step: AuthStep | null;
  busy: boolean;
  onClose: () => void;
  onSubmit: (stepId: string, payload: Record<string, unknown>) => Promise<void>;
  onPoll: (stepId: string) => Promise<void>;
  onCancel: (stepId: string) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [code, setCode] = useState("");
  const pollingRef = useRef(false);
  const onPollRef = useRef(onPoll);
  onPollRef.current = onPoll;

  const stepId = step && "step_id" in step ? step.step_id : null;

  useEffect(() => {
    if (step?.kind === "form") {
      const init: Record<string, string> = {};
      for (const f of step.fields) {
        init[f.name] = f.defaultValue ?? "";
      }
      setValues(init);
    }
    setCode("");
  }, [stepId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-poll while waiting for local redirect callback or device-code completion.
  const pollIntervalMs =
    open && step?.kind === "oauth"
      ? step.callback.mode === "local_redirect"
        ? (step.callback.poll_interval_ms ?? 1500)
        : (step.callback.poll_interval_ms ?? null)
      : open && step?.kind === "device_code"
        ? (step.poll_interval_ms ?? 2000)
        : null;

  useEffect(() => {
    if (!open || !stepId || !pollIntervalMs) return;
    let cancelled = false;
    const id = window.setInterval(() => {
      if (cancelled || pollingRef.current) return;
      pollingRef.current = true;
      void onPollRef.current(stepId).finally(() => {
        pollingRef.current = false;
      });
    }, Math.max(800, pollIntervalMs));
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [open, stepId, pollIntervalMs]);

  const handleDismiss = () => {
    if (step && (step.kind === "oauth" || step.kind === "device_code")) {
      onCancel(step.step_id);
    }
    onClose();
  };

  const title =
    step && "title" in step
      ? step.title
      : accountId
        ? `Authenticate ${accountId}`
        : "Authenticate";

  return (
    <Dialog open={open} onOpenChange={(next) => !next && handleDismiss()}>
      <DialogContent
        title={title}
        description={step && "description" in step ? step.description : undefined}
      >
        {step?.kind === "form" && (
          <form
            className="dialogStack"
            onSubmit={(e) => {
              e.preventDefault();
              void onSubmit(step.step_id, values);
            }}
          >
            <DynamicFields
              fields={step.fields}
              values={values}
              onChange={(k, v) => setValues((prev) => ({ ...prev, [k]: v }))}
            />
            <div className="dialogActions">
              <Button type="button" variant="secondary" size="sm" onClick={handleDismiss}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={busy}>
                Continue
              </Button>
            </div>
          </form>
        )}

        {step?.kind === "oauth" && (
          <div className="dialogStack">
            <div className="oauthLaunchRow">
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => window.open(step.authorize_url, "_blank", "noopener,noreferrer")}
              >
                <ExternalLink size={14} strokeWidth={2} />
                Open Sign-in Page
              </Button>
              <CopyButton value={step.authorize_url} variant="outline" label="Copy Login URL" />
            </div>

            <div className="codeBox oauthUrlBox">
              <a href={step.authorize_url} target="_blank" rel="noreferrer">
                {step.authorize_url}
              </a>
            </div>

            {pollIntervalMs != null && (
              <div className="waitBanner">
                <span className="waitDot" />
                <div className="waitText">
                  <span>Waiting for browser redirect…</span>
                  {step.callback.mode === "local_redirect" && step.callback.redirect_uri && (
                    <span className="rowSub">Listening on {step.callback.redirect_uri}</span>
                  )}
                </div>
              </div>
            )}

            {step.callback.mode === "paste_code" && (
              <form
                className="dialogStack"
                style={{ marginTop: 0 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!code.trim()) return;
                  void onSubmit(step.step_id, { code: code.trim() });
                }}
              >
                <Input
                  label={step.callback.prompt || "Authorization code or callback URL"}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder={step.callback.placeholder || "Paste code or redirect URL…"}
                  required
                />
                <div className="dialogActions">
                  <Button type="button" variant="secondary" size="sm" onClick={handleDismiss}>
                    Cancel
                  </Button>
                  <Button type="submit" variant="primary" size="sm" loading={busy} disabled={!code.trim()}>
                    Complete Sign-in
                  </Button>
                </div>
              </form>
            )}

            {step.callback.mode === "local_redirect" && (
              <>
                {step.callback.paste_prompt && (
                  <details className="detailsBox" style={{ paddingInline: 0, paddingBottom: 0 }}>
                    <summary>Signing in from another device? Paste redirect URL or code</summary>
                    <form
                      className="detailsInner"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!code.trim()) return;
                        void onSubmit(step.step_id, { code: code.trim() });
                      }}
                    >
                      <Input
                        label={step.callback.paste_prompt}
                        value={code}
                        onChange={(e) => setCode(e.target.value)}
                        placeholder="http://localhost:.../callback?code=... or code"
                      />
                      <div className="dialogActions" style={{ marginTop: 0 }}>
                        <Button
                          type="submit"
                          variant="secondary"
                          size="sm"
                          loading={busy}
                          disabled={!code.trim()}
                        >
                          Submit Redirect URL / Code
                        </Button>
                      </div>
                    </form>
                  </details>
                )}

                <div className="dialogActions">
                  <Button type="button" variant="secondary" size="sm" onClick={handleDismiss}>
                    Cancel
                  </Button>
                </div>
              </>
            )}
          </div>
        )}

        {step?.kind === "device_code" && (
          <div className="dialogStack">
            <div className="oauthLaunchRow">
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => window.open(step.verification_uri, "_blank", "noopener,noreferrer")}
              >
                <ExternalLink size={14} strokeWidth={2} />
                Open Verification Page
              </Button>
              <CopyButton value={step.verification_uri} variant="outline" label="Copy URL" />
            </div>

            <div className="codeBox" style={{ fontSize: 20, justifyContent: "center", letterSpacing: "0.06em" }}>
              <span>{step.user_code}</span>
              <CopyButton value={step.user_code} iconOnly variant="plain" />
            </div>

            <div className="waitBanner">
              <span className="waitDot" />
              <div className="waitText">
                <span>Waiting for authorization…</span>
                <span className="rowSub">{step.verification_uri}</span>
              </div>
            </div>

            <div className="dialogActions">
              <Button type="button" variant="secondary" size="sm" onClick={handleDismiss}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        {step?.kind === "terminal" && (
          <div className="dialogStack">
            <p className="rowDesc">{step.instructions}</p>
            <div className="codeBox">
              <span>
                {step.command} {(step.args ?? []).join(" ")}
              </span>
              <CopyButton
                value={`${step.command} ${(step.args ?? []).join(" ")}`.trim()}
                iconOnly
                variant="plain"
              />
            </div>
            <div className="dialogActions">
              <Button variant="secondary" size="sm" onClick={handleDismiss}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={busy}
                onClick={() => void onSubmit(step.step_id, { completed: true })}
              >
                Verify Auth Status
              </Button>
            </div>
          </div>
        )}

        {step?.kind === "done" && (
          <div className="dialogStack">
            <Alert
              tone={step.status === "authenticated" ? "success" : "warning"}
              title={step.status === "authenticated" ? "Authentication complete" : `Status: ${step.status}`}
            >
              {step.message || (step.identity ? `Signed in as ${step.identity}` : undefined)}
            </Alert>
            {step.identity && (
              <div className="rowSub">
                Identity: <Badge tone="neutral" size="sm">{step.identity}</Badge>
              </div>
            )}
            <div className="dialogActions">
              <Button variant="primary" size="sm" onClick={onClose}>
                Done
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function PluginActionDialog({
  open,
  action,
  result,
  busy,
  onClose,
  onRun,
}: {
  open: boolean;
  action: PluginActionDescriptor | null;
  result: RunActionResult | null;
  busy: boolean;
  onClose: () => void;
  onRun: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const [values, setValues] = useState<Record<string, string>>({});

  useEffect(() => {
    const init: Record<string, string> = {};
    for (const f of action?.fields ?? []) {
      init[f.name] = f.defaultValue ?? "";
    }
    setValues(init);
  }, [action]);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        title={action?.label ?? "Plugin Action"}
        description={result ? undefined : action?.description}
      >
        {result ? (
          <div className="dialogStack">
            <Alert tone={result.ok ? "success" : "warning"} title={result.message} />
            {result.data != null && (
              <JsonViewer
                data={result.data}
                rootName="result"
                defaultExpandDepth={2}
                maxHeight={300}
              />
            )}
            <div className="dialogActions">
              <Button variant="primary" size="sm" onClick={onClose}>
                Done
              </Button>
            </div>
          </div>
        ) : action ? (
          <form
            className="dialogStack"
            onSubmit={(e) => {
              e.preventDefault();
              void onRun(values);
            }}
          >
            <DynamicFields
              fields={action.fields ?? []}
              values={values}
              onChange={(k, v) => setValues((prev) => ({ ...prev, [k]: v }))}
            />
            <div className="dialogActions">
              <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant={action.dangerous ? "danger" : "primary"}
                size="sm"
                loading={busy}
              >
                Run Action
              </Button>
            </div>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function PermissionApprovalDialog({
  request,
  onSelect,
  onCancel,
}: {
  request: PermissionRequestParams | null;
  onSelect: (optionId: string) => void;
  onCancel: () => void;
}) {
  const title =
    typeof request?.toolCall?.title === "string"
      ? request.toolCall.title
      : typeof request?.toolCall?.name === "string"
        ? request.toolCall.name
        : "Tool Execution";

  return (
    <Dialog open={Boolean(request)} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent
        title="Permission Requested"
        description={
          request
            ? `Session ${request.sessionId.slice(0, 16)} wants to run "${title}".`
            : undefined
        }
      >
        {request && (
          <div className="dialogStack">
            <Alert tone="warning" title={title}>
              Forwarded via ACP `session/request_permission` (Permission Mode: forward).
            </Alert>
            <JsonViewer
              data={request.toolCall}
              rootName="toolCall"
              defaultExpandDepth={2}
              maxHeight={240}
            />
            <div className="dialogActions" style={{ flexWrap: "wrap" }}>
              <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
                Cancel
              </Button>
              {request.options.map((opt) => {
                const isReject = opt.kind.startsWith("reject");
                const isAlways = opt.kind === "allow_always";
                return (
                  <Button
                    key={opt.optionId}
                    type="button"
                    variant={isReject ? "danger" : isAlways ? "secondary" : "primary"}
                    size="sm"
                    onClick={() => onSelect(opt.optionId)}
                  >
                    {opt.name}
                  </Button>
                );
              })}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
