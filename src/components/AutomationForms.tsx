import React, { useCallback, useEffect, useRef, useState } from 'react';
import { policyParts } from '../data/apiKeys';
import { AutomationInputs, AutomationPlan, AutomationsApi, AutomationSource, AutomationView, givenInputs, inputsOfFile, inputValues, valueText } from '../data/automations';
import { newKey } from '../data/jobs';
import { Button, FieldLabel, Select, Switch } from './Controls';
import { Dialog, DialogActions, DialogBody } from './Dialog';
import { Facts } from './InfoPanel';
import { Loading, Notice } from './Notice';
import { ReadError, useRead } from './SecretField';

// The two forms of the Automations page: Run, with a field for each input, and
// New automation, which shows the service's dry run before it adds anything. A
// refusal shows by the field it is about.

type Typed = Record<string, string | boolean>;

// The words of a refusal, and the field the service says they are about.
interface Refused {
  field: string;
  words: string;
}
// A refusal's words start with its field: "steps[0].uses: names no tool here".
const refusedOf = (words: string, field?: string): Refused => ({ field: field || (/^([a-z_]+(?:[.[][^\s:]*)?): /.exec(words)?.[1] ?? ''), words });
const isInput = (r: Refused | null) => !!r && /^(with|inputs)\b/.test(r.field);
// The input a refusal is about: its field is with or inputs, and its words name
// the input first ("with: session is required").
const inputOf = (r: Refused | null, inputs: AutomationInputs | undefined): string | undefined => {
  if (!r || !isInput(r)) return undefined;
  const name = r.field.split('.')[1] ?? /^[a-z]+: (\S+)/.exec(r.words)?.[1];
  return name !== undefined && inputs?.properties && Object.hasOwn(inputs.properties, name) ? name : undefined;
};

const Why: React.FC<{ children: string }> = ({ children }) => (
  <Notice kind="error" role="alert">
    {children}
  </Notice>
);

// One field per input. One left empty takes its value from given, which its
// placeholder shows, and is marked optional where it may be empty.
const InputFields: React.FC<{
  inputs: AutomationInputs | undefined;
  given: Record<string, unknown>;
  typed: Typed;
  onType: (typed: Typed) => void;
  refused: Refused | null;
  disabled?: boolean;
}> = ({ inputs, given, typed, onType, refused, disabled }) => {
  const at = inputOf(refused, inputs);
  return (
    <>
      {Object.entries(inputs?.properties ?? {}).map(([name, p]) => {
        const has = given[name] ?? p.default;
        const now = typed[name];
        const text = typeof now === 'string' ? now : '';
        const set = (v: string | boolean) => onType({ ...typed, [name]: v });
        const hint = has === undefined ? (p.description ?? '') : valueText(has);
        const field = { name: `input-${name}`, 'aria-label': name, 'aria-description': p.description, placeholder: hint, value: text, disabled, spellCheck: false };
        const wide = p.type === 'object' || p.type === 'array';
        return (
          <div key={name} className="nd-field">
            {p.type !== 'boolean' && <FieldLabel name={name} help={p.description} optional={has !== undefined || !inputs?.required?.includes(name)} />}
            {p.type === 'boolean' ? (
              <Switch name={field.name} label={name} title={p.description} on={typeof now === 'boolean' ? now : has === true} onChange={set} disabled={disabled} />
            ) : p.enum?.length ? (
              <Select name={field.name} label={name} help={p.description} value={text} placeholder={hint || 'Pick one'} options={p.enum.map((v) => ({ value: v, label: v }))} onChange={set} disabled={disabled} />
            ) : wide ? (
              <textarea rows={3} {...field} placeholder={hint || 'As JSON'} onChange={(e) => set(e.target.value)} />
            ) : (
              <input type="text" autoComplete="off" {...field} onChange={(e) => set(e.target.value)} />
            )}
            {at === name && <Why>{refused!.words}</Why>}
          </div>
        );
      })}
      {isInput(refused) && !at && <Why>{refused!.words}</Why>}
    </>
  );
};

// Whether the dialog is still open, for an answer that comes late.
function useAlive() {
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  return alive;
}

export const RunDialog: React.FC<{
  api: AutomationsApi;
  name: string;
  title: string;
  onStarted: (run: string) => void;
  onClose: () => void;
}> = ({ api, name, title, onStarted, onClose }) => {
  const read = useCallback(() => api.one(name), [api, name]);
  const { value: view, error, reload } = useRead(read);
  const [typed, setTyped] = useState<Typed>({});
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<Refused | null>(null);
  const alive = useAlive();
  // The same for one set of values, so a press sent again starts one run.
  const key = useRef('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !view) return;
    setBusy(true);
    setRefused(null);
    key.current ||= newKey('run');
    try {
      const run = await api.start(name, inputValues(view.package.inputs, typed), key.current);
      if (alive.current) onStarted(run);
    } catch (err) {
      if (!alive.current) return;
      setRefused(refusedOf((err as Error).message));
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Run ${title}`} onClose={onClose} busy={busy} onSubmit={submit} className="agent-form auto-run">
      <DialogBody>
        <ReadError error={error} onAgain={reload} />
        {!view && !error && <Loading />}
        {view && (
          <InputFields
            inputs={view.package.inputs}
            given={givenInputs(view)}
            typed={typed}
            onType={(t) => {
              key.current = '';
              setTyped(t);
            }}
            refused={refused}
            disabled={busy}
          />
        )}
        <span className="nd-note">Its steps act with the key this cockpit is signed in with.</span>
        {refused && !isInput(refused) && <Why>{refused.words}</Why>}
      </DialogBody>
      <DialogActions>
        <Button kind="primary" type="submit" className="auto-run-go" disabled={busy || !view}>
          {busy ? 'Starting…' : 'Run'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

const FILE = 'file';

export const NewAutomationDialog: React.FC<{ api: AutomationsApi; onAdded: (a: AutomationView) => void; onClose: () => void }> = ({ api, onAdded, onClose }) => {
  // Without the packages a file can still be pasted.
  const readPackages = useCallback(() => api.packages().catch(() => []), [api]);
  const { value: packages } = useRead(readPackages);
  // A package's name, or FILE.
  const [from, setFrom] = useState(FILE);
  const [text, setText] = useState('');
  const [inputs, setInputs] = useState<AutomationInputs | undefined>(undefined);
  const [typed, setTyped] = useState<Typed>({});
  const [plan, setPlan] = useState<AutomationPlan | null>(null);
  const [refused, setRefused] = useState<Refused | null>(null);
  const [busy, setBusy] = useState<'check' | 'add' | null>(null);
  const alive = useAlive();
  // What is written here now is not what was checked.
  const changed = () => {
    setPlan(null);
    setRefused(null);
  };
  // The fields follow what is picked or pasted.
  useEffect(() => {
    let live = true;
    (from === FILE ? inputsOfFile(text) : api.packageInputs(from)).then(
      (i) => live && setInputs(i),
      (e: Error) => {
        if (!live) return;
        setInputs(undefined);
        setRefused({ field: 'from', words: e.message });
      },
    );
    return () => {
      live = false;
    };
  }, [api, from, text]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || (from === FILE && !text.trim())) return;
    const adds = !!plan?.valid;
    setBusy(adds ? 'add' : 'check');
    setRefused(null);
    const values = inputValues(inputs, typed);
    const what: AutomationSource = { ...(from === FILE ? { file: text } : { from: { package: from } }), ...(Object.keys(values).length ? { with: values } : {}) };
    try {
      if (adds) {
        const made = await api.add(what);
        if (alive.current) onAdded(made);
        return;
      }
      const now = await api.check(what);
      if (!alive.current) return;
      setPlan(now);
      if (!now.valid) setRefused({ field: now.field ?? '', words: now.error ?? 'It cannot be added.' });
    } catch (err) {
      if (alive.current) setRefused(refusedOf((err as Error).message));
    }
    if (alive.current) setBusy(null);
  };

  const ofLines = !!refused?.field.startsWith('lines');
  const missing = [...(plan?.agents ?? []).map((n) => ({ ...n, what: 'agent' })), ...(plan?.integrations ?? []).map((n) => ({ ...n, what: 'integration' }))].filter((n) => n.met !== true);
  const needWords = (met: boolean | undefined) => missing.filter((n) => n.met === met).map((n) => `${n.what} ${n.name}`).join(', ');
  const shown = plan && (plan.steps?.length || plan.lines);
  return (
    <Dialog title="New automation" onClose={onClose} busy={busy === 'add'} onSubmit={submit} className="agent-form auto-new">
      <DialogBody>
        {packages === undefined && <Loading />}
        {!!packages?.length && (
          <div className="nd-field">
            <FieldLabel name="From" />
            <Select
              name="from"
              label="From"
              value={from}
              options={[{ value: FILE, label: 'A file' }, ...packages.map((p) => ({ value: p.package, label: p.title || p.package, group: 'Packages' }))]}
              onChange={(v) => {
                setFrom(v);
                setTyped({});
                changed();
              }}
              disabled={!!busy}
            />
            {refused?.field.startsWith('from') && <Why>{refused.words}</Why>}
          </div>
        )}
        {packages && from === FILE && (
          <div className="nd-field">
            <FieldLabel name="File" />
            <textarea
              name="file"
              rows={12}
              aria-label="File"
              placeholder="Paste the automation's file, as YAML or JSON"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                changed();
              }}
              spellCheck={false}
              disabled={!!busy}
            />
            {refused && !isInput(refused) && !ofLines && <Why>{refused.words}</Why>}
          </div>
        )}
        <InputFields
          inputs={inputs}
          given={{}}
          typed={typed}
          onType={(t) => {
            setTyped(t);
            changed();
          }}
          refused={refused}
          disabled={!!busy}
        />
        {from !== FILE && refused && !isInput(refused) && !ofLines && !refused.field.startsWith('from') && <Why>{refused.words}</Why>}
        {shown && (
          <div className="nd-field auto-plan" role="status">
            {!!plan.steps?.length && (
              <>
                <FieldLabel name="Its steps" />
                <ol className="apps-steps">
                  {plan.steps.map((s, i) => (
                    <li key={i} className="apps-step">
                      {s}
                    </li>
                  ))}
                </ol>
              </>
            )}
            {needWords(false) && <Notice kind="warn">{`Not here: ${needWords(false)}. It can be added, and a step that needs one fails.`}</Notice>}
            {needWords(undefined) && <Notice kind="warn">{`Your key may not see whether these are here: ${needWords(undefined)}.`}</Notice>}
            <FieldLabel name="Its key" />
            {plan.key && <span className="nd-note">{plan.key}</span>}
            {plan.lines && (
              <Facts
                of={[
                  ['It may', policyParts(plan.lines).allow],
                  ['It may not', policyParts(plan.lines).forbid],
                ]}
              />
            )}
            {ofLines && <Why>{refused!.words}</Why>}
          </div>
        )}
      </DialogBody>
      <DialogActions>
        <Button kind="primary" type="submit" className="auto-new-go" disabled={!!busy || !packages || (from === FILE && !text.trim())}>
          {busy === 'add' ? 'Adding…' : busy === 'check' ? 'Checking…' : plan?.valid ? 'Add' : 'Check'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};
