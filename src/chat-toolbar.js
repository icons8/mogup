// Shared UI component used by the real editor and visual/a11y fixture.
function chatToolbarHTML(icon,tr){
  const collapse=tr('chatToolbar.collapse'),reset=tr('chatToolbar.newConversation')
  return '<div class="chatToolbar"><button type="button" id="resetChat">'+icon('RotateCcw')+reset+'</button>'+
    '<button type="button" id="collapseChat" aria-label="'+collapse+'" title="'+collapse+'" aria-controls="conversation" aria-expanded="true">'+icon('ChevronDown',16)+'</button></div>'
}
function syncChatControls(toggle,open,hasHistory){
  toggle.hidden=open||!hasHistory
  toggle.setAttribute('aria-expanded',String(open))
}
function closeChatControl(conversation,toggle,input){
  conversation(false)
  ;(toggle&&!toggle.hidden?toggle:input)?.focus()
}
