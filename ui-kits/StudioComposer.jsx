import React, { useLayoutEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { AssistantRuntimeProvider, ComposerPrimitive, useExternalStoreRuntime } from '@assistant-ui/react'

// Only the bundled SVG fragments from assets/icons.js enter this component.
function Icon({ name, size }) {
  return <svg className="uiIcon" aria-hidden="true" width={size} height={size} viewBox="0 0 24 24"
    dangerouslySetInnerHTML={{ __html: icons[name] }} />
}

function StudioComposer({ controls, submit, draft }) {
  const runtime = useExternalStoreRuntime({ messages: [] })
  const [{ media, busy, title }, setState] = useState({})
  useLayoutEffect(() => {
    controls.setText = text => runtime.thread.composer.setText(text)
    controls.setState = setState
  }, [runtime])

  // tr() comes from i18n.js. setState() runs after a language change and renders the labels again.
  // mogup prepares attachments locally. Its submit handler validates the destination before clearing the draft.
  const send = { id: 'send', title, 'aria-label': tr('composer.send'), disabled: busy }
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ComposerPrimitive.Root id="composer" compact onSubmit={submit}>
        <button type="button" id="attach" aria-label={tr('composer.attach')} title={tr('composer.attach')}>
          <Icon name="Attachment" size={20} />
        </button>
        <input type="file" id="media" accept="image/jpeg,image/png,image/webp,video/*" multiple hidden />
        <ComposerPrimitive.Input id="question" aria-label={tr('composer.message')} autoComplete="off"
          title={tr('composer.enterHint')} rows={1} maxRows={2}
          onChange={event => draft(event.target.value)} cancelOnEscape={false}
          addAttachmentOnPaste={false} unstable_insertNewlineOnTouchEnter />
        <button type="button" id="toggle" hidden aria-label={tr('composer.history')} title={tr('composer.history')} aria-controls="conversation">
          <Icon name="ChevronDown" size={16} />
        </button>
        <button type="button" id="models" aria-controls="modelMenu" aria-expanded="false">
          <span id="modelName" /><span id="effort" /><Icon name="ChevronDown" size={16} />
        </button>
        <button type="button" id="voice" aria-label={tr('composer.dictation')} title={tr('composer.dictation')}><Icon name="Mic" size={16} /></button>
        {media
          ? <button type="submit" {...send}><Icon name="ArrowUp" size={16} /></button>
          : <ComposerPrimitive.Send {...send} onClick={submit}><Icon name="ArrowUp" size={16} /></ComposerPrimitive.Send>}
      </ComposerPrimitive.Root>
    </AssistantRuntimeProvider>
  )
}

window.mountStudioComposer = (host, submit, draft) => {
  const controls = {}
  const root = createRoot(host)
  flushSync(() => root.render(<StudioComposer {...{ controls, submit, draft }} />))
  return controls
}
