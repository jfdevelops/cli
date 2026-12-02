import type { ProjectDetection } from '../../detect/project.js';
import type { Prompter } from '../../prompts/prompter.js';

export type ConfirmedTarget = { path: string; kind: 'app' | 'library'; template?: string };

type DetectedTarget = ProjectDetection['targets'][number];

function describeTarget(target: DetectedTarget) {

  return target.path === '.' ? (target.name ?? 'the project root') : `${target.path}${target.name ? ` (${target.name})` : ''}`;
}

function askKind(target: DetectedTarget, prompter: Prompter) {

  return prompter.select<ConfirmedTarget['kind']>({
    message: `Is ${describeTarget(target)} an app or a library?`,
    choices: [
      { value: 'app', label: 'App', hint: 'deployable application' },
      { value: 'library', label: 'Library', hint: 'published or shared package' },
    ],
    flag: `--targets ${target.path}=<app|library>`,
  });
}

/**
 * Shows detected targets and records their kinds. A kind passed with --targets wins, then the kind already recorded in
 * jfdevelops.json, then the detected one; only a target with none of these is asked about.
 */
export async function chooseTargets(targets: DetectedTarget[], kinds: Map<string, ConfirmedTarget['kind']>, prompter: Prompter, recorded: Array<Pick<ConfirmedTarget, 'path' | 'kind'>> = []) {
  const recordedKinds = new Map(recorded.map((target) => [target.path, target.kind]));

  function describeSource(target: DetectedTarget) {
    if (kinds.has(target.path)) {

      return 'from --targets';
    }

    return recordedKinds.has(target.path) ? 'recorded in jfdevelops.json' : target.reasons.join(', ');
  }

  const unknownPaths = [...kinds.keys()].filter((path) => !targets.some((target) => target.path === path));

  if (unknownPaths.length > 0) {
    throw new Error(`--targets names ${unknownPaths.join(', ')}, which ${unknownPaths.length === 1 ? 'is' : 'are'} not a detected target. Detected: ${targets.map((target) => target.path).join(', ')}.`);
  }

  prompter.note(
    targets.map((target) => `${describeTarget(target)}: ${kinds.get(target.path) ?? recordedKinds.get(target.path) ?? target.kind} (${describeSource(target)})`).join('\n'),
    'Detected targets',
  );

  const confirmed: ConfirmedTarget[] = [];

  for (const target of targets) {
    const kind = kinds.get(target.path) ?? recordedKinds.get(target.path) ?? (target.kind === 'unknown' ? await askKind(target, prompter) : target.kind);

    confirmed.push({ path: target.path, kind });
  }

  return confirmed;
}
