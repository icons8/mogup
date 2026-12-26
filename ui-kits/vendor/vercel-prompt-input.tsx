/*! Modified from vercel/ai-elements, packages/elements/src/prompt-input.tsx.
 * Copyright 2023 Vercel, Inc. Apache-2.0, see vendor/ai-elements.LICENSE
 * and vendor/Apache-2.0.txt. Uncontrolled text-only form without remote
 * generation, attachments or provider. Native controls and scoped CSS. */
import React, { useCallback, useState } from "react";
import type { ComponentProps, FormEvent, FormEventHandler, HTMLAttributes, KeyboardEventHandler } from "react";
import { CornerDownLeftIcon } from "lucide-react";

export interface PromptInputMessage {
  text: string;
  files: never[];
}

export type PromptInputProps = Omit<
  HTMLAttributes<HTMLFormElement>,
  "onSubmit" | "onError"
> & {
  onSubmit: (
    message: PromptInputMessage,
    event: FormEvent<HTMLFormElement>
  ) => void | Promise<void>;
};

export const PromptInput = ({
  className,
  onSubmit,
  children,
  ...props
}: PromptInputProps) => {
  const handleSubmit: FormEventHandler<HTMLFormElement> = useCallback(
    (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const formData = new FormData(form);
      const text = (formData.get("message") as string) || "";
      form.reset();
      onSubmit({ files: [], text }, event);
    },
    [onSubmit]
  );

  return (
    <form onSubmit={handleSubmit} {...props}>
      <div className={className} data-slot="input-group">{children}</div>
    </form>
  );
};

export type PromptInputTextareaProps = ComponentProps<
  "textarea"
>;

export const PromptInputTextarea = ({
  onChange,
  onKeyDown,
  className,
  placeholder = "What would you like to know?",
  ...props
}: PromptInputTextareaProps) => {
  const [isComposing, setIsComposing] = useState(false);

  const handleKeyDown: KeyboardEventHandler<HTMLTextAreaElement> = useCallback(
    (e) => {
      // Call the external onKeyDown handler first
      onKeyDown?.(e);

      // If the external handler prevented default, don't run internal logic
      if (e.defaultPrevented) {
        return;
      }

      if (e.key === "Enter") {
        if (isComposing || e.nativeEvent.isComposing) {
          return;
        }
        if (e.shiftKey) {
          return;
        }
        e.preventDefault();

        // Check if the submit button is disabled before submitting
        const { form } = e.currentTarget;
        const submitButton = form?.querySelector(
          'button[type="submit"]'
        ) as HTMLButtonElement | null;
        if (submitButton?.disabled) {
          return;
        }

        form?.requestSubmit();
      }
    },
    [onKeyDown, isComposing]
  );

  const handleCompositionEnd = useCallback(() => setIsComposing(false), []);
  const handleCompositionStart = useCallback(() => setIsComposing(true), []);

  return (
    <textarea
      className={className}
      name="message"
      onCompositionEnd={handleCompositionEnd}
      onCompositionStart={handleCompositionStart}
      onKeyDown={handleKeyDown}
      onChange={onChange}
      placeholder={placeholder}
      {...props}
    />
  );
};

export const PromptInputSubmit = ({
  children,
  ...props
}: ComponentProps<"button">) => (
  <button type="submit" {...props}>
    {children ?? <CornerDownLeftIcon size={15} />}
  </button>
);
