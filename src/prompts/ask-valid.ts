import type { Prompter, TextOptions } from './prompter.js';

export type Validated<Value> = { value: Value } | { error: string };

/**
 * Asks a text question until the trimmed answer passes validation, showing the reason after each
 * rejected answer. Cancelling still rejects, so a wrong answer never discards the answers before it.
 * When questions are answered by their defaults, an invalid default fails instead of asking again.
 */
export async function askValidText<Value>(prompter: Prompter, options: TextOptions, validate: (answer: string) => Validated<Value>) {
  while (true) {
    const result = validate((await prompter.text(options)).trim());

    if ('value' in result) {

      return result.value;
    }

    if (!prompter.isInteractive) {
      throw new Error(options.flag ? `${result.error} Pass ${options.flag}.` : result.error);
    }

    prompter.warn(result.error);
  }
}
