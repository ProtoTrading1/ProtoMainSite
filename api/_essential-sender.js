// Keep account and order mail separate from sender-specific marketing opt-outs.
// Never fall back to the campaign sender or retry a blocked address.
export function essentialSender() {
  return {
    sender: { name: 'Proto Trading', email: 'notifications@proto.co.za' },
    replyTo: { email: 'online@proto.co.za' },
  };
}
