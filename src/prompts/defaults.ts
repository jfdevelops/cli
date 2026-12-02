import type { Prompter } from './prompter.js';

export class MissingAnswerError extends Error {
  override name = 'MissingAnswerError';
}

function missing(message: string, flag: string | undefined): never {
  const question = `No default answers "${message}".`;

  throw new MissingAnswerError(flag ? `${question} Pass ${flag}, or run the command in a terminal without --yes.` : `${question} Run the command in a terminal without --yes to choose.`);
}

/**
 * Keeps a prompter's output but answers every question with its default, for `--yes` and runs without a terminal.
 * A question without a default fails with the flag that answers it, so a missing choice never hangs or guesses.
 */
export function answerWithDefaults(prompter: Prompter): Prompter {

  return {
    ...prompter,
    isInteractive: false,
    text: async ({ message, defaultValue, flag }) => defaultValue ?? missing(message, flag),
    select: async ({ message, choices, initialValue, flag }) => {
      const [only] = choices;

      if (initialValue !== undefined) {

        return initialValue;
      }

      return only && choices.length === 1 ? only.value : missing(message, flag);
    },
    multiselect: async ({ message, initialValues, flag }) => initialValues ?? missing(message, flag),
  };
}
