export const MIN_PASSWORD_LENGTH = 10;

export function passwordRequirements(value) {
  const password = String(value || '');
  return [
    { label: 'At least 10 characters', met: password.length >= MIN_PASSWORD_LENGTH },
    { label: 'An uppercase letter', met: /[A-Z]/.test(password) },
    { label: 'A lowercase letter', met: /[a-z]/.test(password) },
    { label: 'A number', met: /[0-9]/.test(password) },
    { label: 'A symbol', met: /[^A-Za-z0-9\s]/.test(password) },
  ];
}

export function passwordPolicyError(password) {
  const missing = passwordRequirements(password).filter(rule => !rule.met);
  return missing.length ? 'Password needs ' + missing.map(rule => rule.label.toLowerCase()).join(', ') + '.' : '';
}
