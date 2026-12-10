// LocalStorage keys (used strictly for browser session cache, never seeded with dummy records)
const KEYS = {
  VENUES: 'queueless_venues_v1',
  USER_TOKENS: 'queueless_tokens_v1',
  THEME: 'queueless_theme_v1',
};

export function getStoredVenues() {
  try {
    const data = localStorage.getItem(KEYS.VENUES);
    return data ? JSON.parse(data) : [];
  } catch (err) {
    console.error('Error reading venues from localStorage:', err);
    return [];
  }
}

export function saveVenues(venues) {
  try {
    localStorage.setItem(KEYS.VENUES, JSON.stringify(venues));
  } catch (err) {
    console.error('Error saving venues to localStorage:', err);
  }
}

export function getStoredUserTokens() {
  try {
    const data = localStorage.getItem(KEYS.USER_TOKENS);
    return data ? JSON.parse(data) : [];
  } catch (err) {
    console.error('Error reading user tokens from localStorage:', err);
    return [];
  }
}

export function saveUserTokens(tokens) {
  try {
    localStorage.setItem(KEYS.USER_TOKENS, JSON.stringify(tokens));
  } catch (err) {
    console.error('Error saving user tokens to localStorage:', err);
  }
}

export function getStoredTheme() {
  try {
    return localStorage.getItem(KEYS.THEME) || 'light';
  } catch {
    return 'light';
  }
}

export function saveStoredTheme(theme) {
  try {
    localStorage.setItem(KEYS.THEME, theme);
  } catch (err) {
    console.error('Error saving theme to localStorage:', err);
  }
}

export const saveStoredVenues = saveVenues;
export const saveStoredUserTokens = saveUserTokens;
export const saveTheme = saveStoredTheme;

export function clearQueueCache() {
  localStorage.removeItem(KEYS.VENUES);
  localStorage.removeItem(KEYS.USER_TOKENS);
  return { venues: [], tokens: [] };
}
