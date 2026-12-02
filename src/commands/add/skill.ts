import type { ConflictResolution } from '../../plan/apply.js';
import type { Prompter } from '../../prompts/prompter.js';
import type { CatalogSkill } from '../../skills/catalog.js';
import type { ProjectAdditions } from './additions.js';
import { applyAdditions, type AddStatus } from './apply.js';

function describeSource(skill: CatalogSkill) {
  const scopes = skill.scopes.map((scope) => (scope === '.' ? 'project root' : scope)).join(', ');

  return `${skill.source.package}@${skill.source.version} · ${scopes}`;
}

function getSourceKey(skill: CatalogSkill) {

  return `${skill.source.package}@${skill.source.version}`;
}

// Keeps the candidates from a requested `package` or `package@version`, failing when none match.
function filterBySource(candidates: CatalogSkill[], source: string) {
  const matches = candidates.filter((candidate) => candidate.source.package === source || getSourceKey(candidate) === source);

  if (matches.length === 0) {
    throw new Error(`${candidates[0]?.name} is not provided by ${source}. Available: ${candidates.map((candidate) => getSourceKey(candidate)).join(', ')}.`);
  }

  return matches;
}

/**
 * Picks the source for a skill name, using the requested source when given and asking only when several packages or
 * versions still provide it. `flag` names how to answer without asking, when the command has a way.
 */
export async function chooseSource(candidates: CatalogSkill[], prompter: Prompter, source?: string, flag?: string) {
  const matches = source ? filterBySource(candidates, source) : candidates;
  const [only] = matches;

  if (only && matches.length === 1) {

    return only;
  }

  const key = await prompter.select({
    message: `${matches[0]?.name} is provided by more than one package or version. Which should be installed?`,
    choices: matches.map((candidate) => ({ value: getSourceKey(candidate), label: describeSource(candidate) })),
    ...(flag ? { flag } : {}),
  });

  return matches.find((candidate) => getSourceKey(candidate) === key);
}

type AddSkillOptions = { source?: string; conflicts?: ConflictResolution };

/** Enables one skill from an installed package without revisiting the rest of the setup. */
export async function addSkill(additions: ProjectAdditions, name: string, prompter: Prompter, { source: requestedSource, conflicts }: AddSkillOptions = {}): Promise<AddStatus> {
  if (additions.config.skills.some((skill) => skill.name === name)) {
    prompter.outro(`${name} is already enabled. Run jfdevelops skills sync to update it.`);

    return 'unchanged';
  }

  const candidates = additions.skills.filter((skill) => skill.name === name);

  if (candidates.length === 0) {
    const available = [...new Set(additions.skills.map((skill) => skill.name))];

    throw new Error(`No installed package provides a skill named ${name}.${available.length > 0 ? ` Available: ${available.join(', ')}.` : ''}`);
  }

  const source = await chooseSource(candidates, prompter, requestedSource, '--source <package[@version]>');
  const status = await applyAdditions(additions, { skills: source ? [source] : [] }, prompter, conflicts);

  if (status === 'complete') {
    prompter.outro(`Enabled ${name}.`);
  }

  return status;
}

/** Lets the user pick any number of available skills, resolving names with several sources one at a time. */
export async function chooseSkills(additions: ProjectAdditions, prompter: Prompter) {
  const names = [...new Set(additions.skills.map((skill) => skill.name))];
  const selectedNames = await prompter.multiselect({
    message: 'Select skills to add',
    choices: names.map((name) => {
      const candidates = additions.skills.filter((skill) => skill.name === name);

      return { value: name, label: name, hint: candidates.length === 1 && candidates[0] ? describeSource(candidates[0]) : `${candidates.length} sources` };
    }),
    flag: 'a skill name: jfdevelops add skill <name>',
  });
  const selected: CatalogSkill[] = [];

  for (const name of selectedNames) {
    const source = await chooseSource(additions.skills.filter((skill) => skill.name === name), prompter, undefined, 'jfdevelops add skill <name> --source <package[@version]>');

    if (source) {
      selected.push(source);
    }
  }

  return selected;
}
