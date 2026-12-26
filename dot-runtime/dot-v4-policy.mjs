// Start the crash-safe durable revocation before waiting for any renderer IPC.
// Neither failure may suppress the other operation. Caller gates local access
// synchronously before invoking this function.
export async function disableActiveFramePolicy(store,revokeRenderer){
  let durable,renderer
  try{durable=Promise.resolve(store.saveActiveFrameConsent(false))}
  catch(e){durable=Promise.reject(e)}
  try{renderer=Promise.resolve(revokeRenderer())}
  catch(e){renderer=Promise.reject(e)}
  const [saved,revoked]=await Promise.allSettled([durable,renderer])
  if(saved.status==='rejected')throw saved.reason
  if(revoked.status==='rejected')throw revoked.reason
}
