const fields = Object.keys(DEFAULT_SETTINGS).map((key) => document.getElementById(key));
const saved = document.getElementById('saved');
const prop = (field) => (field.type === 'checkbox' ? 'checked' : 'value');

function show(settings) {
  for (const field of fields) field[prop(field)] = settings[field.id];
  document.getElementById('folder').disabled = !settings.useFolders;
}

async function store() {
  const settings = {};
  for (const field of fields) {
    const value = field[prop(field)];
    settings[field.id] = typeof value === 'string' ? value.trim() || DEFAULT_SETTINGS[field.id] : value;
  }
  document.getElementById('folder').disabled = !settings.useFolders;
  await chrome.storage.local.set({ settings });
  saved.textContent = 'Saved ✓';
}

chrome.storage.local.get('settings').then(({ settings }) => show({ ...DEFAULT_SETTINGS, ...settings }));
for (const field of fields) field.addEventListener('input', store);
document.getElementById('reset').addEventListener('click', () => {
  show(DEFAULT_SETTINGS);
  store();
});
