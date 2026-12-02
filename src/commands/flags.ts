import { agentNames, type AgentName } from '../skills/agents.js';

export function parseCommaList(value: string | undefined) {
  if (value === undefined || value.trim() === '') {

    return [];
  }

  return value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export function parseAgentsFlag(value: string | undefined): AgentName[] {
  if (value === undefined) {

    return [...agentNames];
  }

  const names = parseCommaList(value);
  const invalid = names.filter((name) => !agentNames.includes(name as AgentName));

  if (invalid.length > 0) {
    throw new Error(`Unknown agent(s): ${invalid.join(', ')}. Use ${agentNames.join(', ')}.`);
  }

  if (names.length === 0) {
    throw new Error(`Pass at least one agent, or omit --agents to use all of them (${agentNames.join(', ')}).`);
  }

  return [...new Set(names)] as AgentName[];
}

/** Parses `path=kind` pairs such as `.=app,packages/ui=library` into kinds by target path. */
export function parseTargetsFlag(value: string | undefined) {
  const kinds = new Map<string, 'app' | 'library'>();

  for (const pair of parseCommaList(value)) {
    const separator = pair.lastIndexOf('=');
    const path = pair.slice(0, separator).trim().replace(/^\.\/(?=.)/, '').replace(/\/+$/, '') || '.';
    const kind = pair.slice(separator + 1).trim();

    if (separator === -1 || (kind !== 'app' && kind !== 'library')) {
      throw new Error(`Invalid --targets entry: ${pair}. Use path=app or path=library, such as .=library in a single-package project or packages/ui=library,apps/web=app in a workspace.`);
    }

    kinds.set(path, kind);
  }

  return kinds;
}

export function parseEnumFlag<Value extends string>(label: string, value: string | undefined, allowed: readonly Value[], fallback?: Value): Value {
  if (value === undefined) {
    if (fallback !== undefined) {

      return fallback;
    }

    throw new Error(`Missing --${label}. Use one of: ${allowed.join(', ')}.`);
  }

  if (!allowed.includes(value as Value)) {
    throw new Error(`Unknown ${label}: ${value}. Use one of: ${allowed.join(', ')}.`);
  }

  return value as Value;
}
