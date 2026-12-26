import React, { useRef, useState } from 'react'
import { AssistantRuntimeProvider, ComposerPrimitive, useExternalStoreRuntime } from '@assistant-ui/react'
import { ArrowUp, Plus } from 'lucide-react'
import * as Agents from './vendor/agents-prompt-input'
import * as Vercel from './vendor/vercel-prompt-input'
import './composer.css'

const inputProps = {
  'aria-label': 'Scene command',
  placeholder: 'Make the background light blue',
  rows: 1,
}
const sendProps = { 'aria-label': 'Run the command', title: 'Run the command (Enter)' }

function AddImage({ onFile }) {
  const input = useRef(null)
  return <>
    <button type="button" className="mk-add" aria-label="Add an image to the object"
      title="Add an image to the object" onClick={() => input.current.click()}>
      <Plus size={17} />
    </button>
    <input type="file" hidden ref={input} accept="image/*" onChange={event => {
      const file = event.target.files[0]
      event.target.value = ''
      if (file) onFile(file)
    }} />
  </>
}

function AssistantComposer({ onPrompt, onFile }) {
  const runtime = useExternalStoreRuntime({
    messages: [],
    async onNew({ content }) {
      const text = content.find(part => part.type === 'text')?.text.trim()
      if (text) onPrompt(text)
    },
  })
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ComposerPrimitive.Root className="mk-compose mk-assistant" compact>
        <AddImage onFile={onFile} />
        <ComposerPrimitive.Input {...inputProps} maxRows={2} addAttachmentOnPaste={false} />
        <ComposerPrimitive.Send className="mk-send" {...sendProps}>
          <ArrowUp size={17} />
        </ComposerPrimitive.Send>
      </ComposerPrimitive.Root>
    </AssistantRuntimeProvider>
  )
}

function VercelPromptInput({ onPrompt, onFile }) {
  const [canSubmit, setCanSubmit] = useState(false)

  function submit({ text }) {
    setCanSubmit(false)
    if (text.trim()) onPrompt(text.trim())
  }

  return (
    <Vercel.PromptInput className="mk-compose mk-vercel" onSubmit={submit}>
      <AddImage onFile={onFile} />
      <Vercel.PromptInputTextarea {...inputProps}
        onChange={event => setCanSubmit(!!event.target.value.trim())} />
      <Vercel.PromptInputSubmit className="mk-send" {...sendProps} disabled={!canSubmit} />
    </Vercel.PromptInput>
  )
}

function AgentsPromptInput({ onPrompt, onFile }) {
  const [value, setValue] = useState('')

  function submit() {
    if (!value.trim()) return
    onPrompt(value.trim())
    setValue('')
  }

  return (
    <Agents.PromptInput className="mk-compose mk-agents" maxHeight={40}
      value={value} onValueChange={setValue} onSubmit={submit}>
      <Agents.PromptInputTextarea {...inputProps} />
      <Agents.PromptInputActions className="mk-actions">
        <AddImage onFile={onFile} />
        <button type="button" className="mk-send" {...sendProps} onClick={submit} disabled={!value.trim()}>
          <ArrowUp size={17} />
        </button>
      </Agents.PromptInputActions>
    </Agents.PromptInput>
  )
}

export function Composer({ kit, onPrompt, onFile }) {
  const Input = { assistant: AssistantComposer, vercel: VercelPromptInput, agents: AgentsPromptInput }[kit]
  return <Input onPrompt={onPrompt} onFile={onFile} />
}
