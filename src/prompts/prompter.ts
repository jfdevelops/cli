export type Choice<Value extends string> = { value: Value; label: string; hint?: string };

/**
 * Names how to give an answer without being asked, such as a flag (`--kind <app|library>`) or an argument, so an
 * unanswerable question can say what to pass instead.
 */
type Answerable = { flag?: string };

export type TextOptions = Answerable & { message: string; defaultValue?: string; placeholder?: string };

export type SelectOptions<Value extends string> = Answerable & { message: string; choices: Choice<Value>[]; initialValue?: Value };

export type MultiselectOptions<Value extends string> = Answerable & { message: string; choices: Choice<Value>[]; initialValues?: Value[] };

/**
 * Terminal input and output used by commands, so flows can run against Clack or a scripted test double.
 * Questions only collect what the command and its flags left open; there is no yes/no confirmation, because
 * running a command is the decision to do it. Prompts reject with PromptCancelledError when the user cancels.
 */
export type Prompter = {
  /** False when questions are answered by their defaults, as with `--yes` or without a terminal. */
  isInteractive: boolean;
  intro: (title: string) => void;
  outro: (message: string) => void;
  cancel: (message: string) => void;
  note: (message: string, title?: string) => void;
  info: (message: string) => void;
  warn: (message: string) => void;
  success: (message: string) => void;
  error: (message: string) => void;
  /**
   * A placeholder is a grey example that is never returned. A default value is shown grey in the same way
   * and is what an empty answer returns, so pressing Enter accepts it and typing replaces it.
   */
  text: (options: TextOptions) => Promise<string>;
  select: <Value extends string>(options: SelectOptions<Value>) => Promise<Value>;
  multiselect: <Value extends string>(options: MultiselectOptions<Value>) => Promise<Value[]>;
};

export class PromptCancelledError extends Error {
  override name = 'PromptCancelledError';
}
