import { answerWithDefaults } from './defaults.js';
import type { Prompter } from './prompter.js';

function unreachable(): never {
  throw new Error('Questions are answered by their defaults without a terminal.');
}

/**
 * Writes progress to stdout/stderr for runs without a terminal and answers every question with its
 * default, so a missing flag surfaces as a clear failure instead of hanging.
 */
export function createLoggingPrompter(): Prompter {

  return answerWithDefaults({
    isInteractive: false,
    intro: (title) => {
      console.log(title);
    },
    outro: (message) => {
      console.log(message);
    },
    cancel: (message) => {
      console.error(message);
    },
    note: (message, title) => {
      console.log(title ? `${title}\n${message}` : message);
    },
    info: (message) => {
      console.log(message);
    },
    warn: (message) => {
      console.warn(message);
    },
    success: (message) => {
      console.log(message);
    },
    error: (message) => {
      console.error(message);
    },
    text: async () => unreachable(),
    select: async () => unreachable(),
    multiselect: async () => unreachable(),
  });
}
