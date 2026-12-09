import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ConsentPanel } from '../src/components/ConsentPanel';
import { permissionId } from '../src/components/consentPermission';
import { DEFAULT_CONSENT_LABELS } from '../src/components/consentLabels';

const noop = (): void => {};
const perms = [
  { streamId: 'body-weight', level: 'read' as const, name: 'Weight' },
  { streamId: 'symptom', level: 'contribute' as const, defaultName: 'Symptoms' },
  { streamId: '*', level: 'manage' as const }
];

describe('ConsentPanel', () => {
  it('renders app name, permissions with level labels and the default buttons', () => {
    const html = renderToStaticMarkup(
      <ConsentPanel app={{ name: 'Mira' }} permissions={perms} onAccept={noop} onRefuse={noop} />
    );
    expect(html).toContain('Mira is requesting permission to:');
    expect(html).toContain('Weight');
    expect(html).toContain('Symptoms');
    expect(html).toContain(DEFAULT_CONSENT_LABELS.streamAll);
    expect(html).toContain('>read<');
    expect(html).toContain('>contribute<');
    expect(html).toContain('>manage<');
    expect(html).toContain('>Allow<');
    expect(html).toContain('>Refuse<');
    expect(html).not.toContain('disabled=""');
  });

  it('honours label overrides and placeholders', () => {
    const html = renderToStaticMarkup(
      <ConsentPanel
        app={{ name: 'Mira' }}
        permissions={perms}
        expireAfterSeconds={3600}
        mismatchWarning
        onAccept={noop}
        onRefuse={noop}
        labels={{ requesting: '{app} demande :', accept: 'Accepter', expiresAfter: 'Expire après {seconds} s', eyebrow: '', footnote: '' }}
      />
    );
    expect(html).toContain('Mira demande :');
    expect(html).toContain('>Accepter<');
    expect(html).toContain('Expire après 3600 s');
    expect(html).toContain(DEFAULT_CONSENT_LABELS.mismatchWarning);
    expect(html).not.toContain('Permission request');
    expect(html).not.toContain('revoke this access');
  });

  it('shows the empty-permissions text, consent text and disables buttons while busy', () => {
    const html = renderToStaticMarkup(
      <ConsentPanel app={{ name: 'X' }} consentText='Line one\nLine two' permissions={[]} busy='accepting' onAccept={noop} onRefuse={noop} />
    );
    expect(html).toContain(DEFAULT_CONSENT_LABELS.noPermissions);
    expect(html).toContain('Line one');
    expect(html).toContain('>Allowing…<');
    expect((html.match(/disabled=""/g) ?? []).length).toBe(2);
  });

  it('shows a custom title while `{app}` labels still use the plain name', () => {
    const html = renderToStaticMarkup(
      <ConsentPanel app={{ name: 'Mira' }} title='Mira would like to connect' permissions={perms} onAccept={noop} onRefuse={noop} />
    );
    expect(html).toContain('Mira would like to connect');
    expect(html).toContain('Mira is requesting permission to:');
    expect(html).not.toContain('would like to connect is requesting');
  });

  it('renders a custom mismatch text and children above the buttons', () => {
    const html = renderToStaticMarkup(
      <ConsentPanel app={{ name: 'X' }} permissions={perms} mismatchWarning='Custom warning' onAccept={noop} onRefuse={noop}>
        <span>extra</span>
      </ConsentPanel>
    );
    expect(html).toContain('Custom warning');
    expect(html.indexOf('extra')).toBeLessThan(html.indexOf('>Refuse<'));
  });
});

/**
 * `consentText` is the only part of this panel the requesting app writes, and
 * the only place a user learns in their own words what an app will do with
 * their data. `B-2026-09-15-3` was that a consent screen stopped passing it, so
 * the user approved an access knowing only an app id and a list of stream names.
 *
 * The prop was widened from `string` to `ReactNode` there: a consumer that
 * parses the message (it is markdown by convention) can pass elements instead of
 * losing the formatting. Rendering stays the consumer's job on purpose — this
 * text is untrusted, so the panel must never be handed raw HTML to inject.
 */
describe('ConsentPanel consentText (B-2026-09-15-3)', () => {
  it('renders a node as elements, not as escaped text', () => {
    const html = renderToStaticMarkup(
      <ConsentPanel
        app={{ name: 'X' }}
        consentText={<p><strong>We read</strong> your basal temperature.</p>}
        permissions={perms}
        onAccept={noop}
        onRefuse={noop}
      />
    );
    expect(html).toContain('<strong>We read</strong>');
    expect(html).not.toContain('&lt;strong&gt;');
  });

  it('keeps pre-line wrapping for a string, and drops it for a node', () => {
    // A plain string still relies on the panel to honour its newlines; a node
    // brings its own block structure, and pre-line there would double the gaps.
    const asString = renderToStaticMarkup(
      <ConsentPanel app={{ name: 'X' }} consentText={'a\nb'} permissions={[]} onAccept={noop} onRefuse={noop} />
    );
    const asNode = renderToStaticMarkup(
      <ConsentPanel app={{ name: 'X' }} consentText={<p>a</p>} permissions={[]} onAccept={noop} onRefuse={noop} />
    );
    expect(asString).toContain('whitespace-pre-line');
    expect(asNode).not.toContain('whitespace-pre-line');
  });

  it('renders the message BEFORE the permission list', () => {
    // Reading order is the requirement, not merely presence: what the app says
    // it will do, then the technical breakdown it introduces. Passing the
    // message through `children` would render it below the list instead.
    const html = renderToStaticMarkup(
      <ConsentPanel
        app={{ name: 'Mira' }}
        consentText='WHY-WE-WANT-IT'
        permissions={perms}
        onAccept={noop}
        onRefuse={noop}
      />
    );
    expect(html.indexOf('WHY-WE-WANT-IT')).toBeGreaterThan(-1);
    expect(html.indexOf('WHY-WE-WANT-IT')).toBeLessThan(html.indexOf('is requesting permission to:'));
  });

  it('renders no consent block at all when absent or empty', () => {
    for (const value of [undefined, null, '']) {
      const html = renderToStaticMarkup(
        <ConsentPanel app={{ name: 'X' }} consentText={value} permissions={perms} onAccept={noop} onRefuse={noop} />
      );
      // Match the consent block specifically — `bg-gray-100` alone also
      // appears on the permission rows.
      expect(html).not.toContain('rounded-lg bg-gray-100 p-4');
    }
  });
});

/**
 * This suite renders to static markup, like the rest of this file — the repo has no jsdom or
 * testing-library and adding one for this would be scope creep into a shared lib. So these
 * assert the RENDERING contract (which boxes appear, which are checked, which are locked),
 * which is what the consent sidecar actually specifies. The toggle behaviour is exercised for
 * real in app-web-user-account's browser verification.
 */
describe('[CPG] granular consent (pryv authRequest.consent)', () => {
  const three = [
    { streamId: 'diary', level: 'read' as const, defaultName: 'Diary' },
    { streamId: 'location', level: 'read' as const, defaultName: 'Location' },
    { streamId: 'health', level: 'read' as const, defaultName: 'Health' }
  ];
  const html = (consent?: object): string =>
    renderToStaticMarkup(
      <ConsentPanel app={{ name: 'App' }} permissions={three} consent={consent as never} onAccept={noop} onRefuse={noop} />
    );

  it('[CPG1] no consent sidecar: no checkboxes, exactly as before', () => {
    expect(html()).not.toContain('type="checkbox"');
  });

  it('[CPG2] allowUserChoice false is still all-or-nothing', () => {
    expect(html({ allowUserChoice: false })).not.toContain('type="checkbox"');
  });

  it('[CPG3] allowUserChoice renders one checkbox per permission', () => {
    expect(html({ allowUserChoice: true }).match(/type="checkbox"/g)).toHaveLength(3);
  });

  it('[CPG4] an opt-in entry renders UNCHECKED; the others are checked', () => {
    const out = html({ allowUserChoice: true, optIn: ['location'] });
    const boxes = out.split('type="checkbox"').slice(1);
    expect(boxes).toHaveLength(3);
    // React omits `checked` markup when false, so an unchecked box is the one without it.
    const checked = boxes.map((b) => b.slice(0, b.indexOf('/>')).includes('checked'));
    expect(checked).toEqual([true, false, true]);
  });

  it('[CPG5] a mandatory entry is checked AND disabled, and marked required', () => {
    const out = html({ allowUserChoice: true, mandatory: ['diary'] });
    const first = out.split('type="checkbox"')[1];
    const attrs = first.slice(0, first.indexOf('/>'));
    expect(attrs).toContain('checked');
    expect(attrs).toContain('disabled');
    expect(out).toContain(DEFAULT_CONSENT_LABELS.required);
  });

  it('[CPG6] a mandatory entry that is also opt-in stays selected — mandatory wins', () => {
    const out = html({ allowUserChoice: true, mandatory: ['location'], optIn: ['location'] });
    const second = out.split('type="checkbox"')[2];
    expect(second.slice(0, second.indexOf('/>'))).toContain('checked');
  });
});

/**
 * A long request (a patient portal connector asks for 146 streams) reads as collapsible groups the consumer computes;
 * without `groups` the list is exactly the flat one every other consumer renders (the account app shares the panel).
 */
describe('[CPGR] permission groups', () => {
  const many = [
    { streamId: 'body-blood-creatinine', level: 'contribute' as const, name: 'Creatinine · Blood' },
    { streamId: 'body-urine-creatinine', level: 'contribute' as const, name: 'Creatinine · Urine' },
    { streamId: 'body-blood-fsh', level: 'contribute' as const, name: 'FSH · Blood' },
    { streamId: 'allergy', level: 'contribute' as const, name: 'Allergies' }
  ];
  const groups = [
    { id: 'blood', label: 'Blood', permissionIds: ['body-blood-creatinine', 'body-blood-fsh'] },
    { id: 'urine', label: 'Urine', permissionIds: ['body-urine-creatinine'] },
    { id: 'empty', label: 'Nothing here', permissionIds: ['not-requested'] }
  ];
  const render = (g?: object | null, consent?: object): string => renderToStaticMarkup(
    <ConsentPanel app={{ name: 'App' }} permissions={many} groups={g as never} consent={consent as never} onAccept={noop} onRefuse={noop} />
  );

  it('[CPGR1] no groups, null or an empty array: the flat list, markup unchanged', () => {
    const flat = render();
    expect(flat).not.toContain('<details');
    expect(flat).not.toContain('consent-groups');
    expect(render(null)).toBe(flat);
    expect(render([])).toBe(flat);
  });

  it('[CPGR2] renders each group as a closed <details> with its count, in the order given', () => {
    const html = render(groups);
    expect(html.match(/<details/g)).toHaveLength(2);
    expect(html).not.toContain(' open=""');
    expect(html).toContain('Blood (2)');
    expect(html).toContain('Urine (1)');
    expect(html.indexOf('Blood (2)')).toBeLessThan(html.indexOf('Urine (1)'));
  });

  it('[CPGR3] drops a group with no requested permission', () => {
    expect(render(groups)).not.toContain('Nothing here');
  });

  it('[CPGR4] lists each permission once: the ungrouped ones first, the grouped ones inside their group', () => {
    const html = render(groups);
    for (const name of ['Creatinine · Blood', 'Creatinine · Urine', 'FSH · Blood', 'Allergies']) {
      expect(html.split(name)).toHaveLength(2);
    }
    expect(html.indexOf('FSH · Blood')).toBeLessThan(html.indexOf('Urine (1)'));
    // a wide grant left out of the groups is never folded away below them
    expect(html.indexOf('Allergies')).toBeLessThan(html.indexOf('<details'));
  });

  it('[CPGR7] each summary has an accessible name with its count, and a focus-visible ring', () => {
    const html = render(groups);
    expect(html).toContain('aria-label="Blood, 2 permissions"');
    expect(html).toContain('aria-label="Urine, 1 permission"');
    expect(html).toContain('focus-visible:ring-2');
    const fr = renderToStaticMarkup(
      <ConsentPanel app={{ name: 'App' }} permissions={many} groups={groups} labels={{ groupSummary: '{group}, {count} autorisations' }} onAccept={noop} onRefuse={noop} />
    );
    expect(fr).toContain('aria-label="Blood, 2 autorisations"');
  });

  it('[CPGR5] a permission named by two groups shows in the first only', () => {
    const html = render([...groups, { id: 'again', label: 'Again', permissionIds: ['body-blood-fsh'] }]);
    expect(html.split('FSH · Blood')).toHaveLength(2);
    expect(html).not.toContain('Again (');
  });

  it('[CPGR6] a selectable list keeps one checkbox per permission inside the groups', () => {
    expect(render(groups, { allowUserChoice: true }).match(/type="checkbox"/g)).toHaveLength(4);
  });
});

describe('[CPI] permissionId', () => {
  it('[CPI1] is the streamId for a stream permission', () => {
    expect(permissionId({ streamId: 'diary', level: 'read' })).toBe('diary');
  });
  it('[CPI2] is the feature name for a feature permission', () => {
    expect(permissionId({ streamId: '', level: 'read', feature: 'selfRevoke' } as never)).toBe('selfRevoke');
  });
});
