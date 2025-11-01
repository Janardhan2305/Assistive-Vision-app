/* =========================================================================
 * app.js (WITH Language Support & Offline Audio)
 * ========================================================================= */

const API_URL = 'http://localhost:3000/api';
let activePage = 'login';

/* =========================================================================
 * JWT Helper
 * ========================================================================= */

// NEW: Decodes the JWT token to get user info
function parseJwt(token) {
  try {
    const base64Url = token.split('.')[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(jsonPayload);
  } catch (e) {
    console.error('Failed to parse JWT', e);
    return null;
  }
}

// NEW: Gets the saved language for TTS/STT
function getUserLanguage() {
  return localStorage.getItem('userLanguage') || 'en-US'; // 'en-US' is fallback
}
// NEW: Gets language code for API
function getLanguageCode() {
  return localStorage.getItem('userLanguageCode') || 'en'; // 'en' is fallback
}

/* =========================================================================
 * Core Helpers (Speech, Sound)
 * ========================================================================= */

function speak(text, opts = {}, onEndCallback = null) {
  if (!('speechSynthesis' in window)) {
    if (onEndCallback) onEndCallback();
    return;
  }
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  
  // UPDATED: Use the user's saved language
  u.lang = getUserLanguage(); 
  u.rate = opts.rate || 1;
  
  if (onEndCallback) {
    u.onend = onEndCallback;
  }
  window.speechSynthesis.speak(u);
}

function playBeep(frequency = 880, duration = 200, callback) {
  try {
    const audioContext = new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = audioContext.createOscillator();
    const gainNode = audioContext.createGain();
    oscillator.connect(gainNode);
    gainNode.connect(audioContext.destination);
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;
    gainNode.gain.setValueAtTime(0.1, audioContext.currentTime);
    oscillator.start(audioContext.currentTime);
    oscillator.stop(audioContext.currentTime + duration / 1000);
    if (callback) {
      setTimeout(callback, duration + 50);
    }
  } catch (e) {
    console.warn('Could not play beep', e);
    if (callback) {
      callback();
    }
  }
}

function listenOnce(callback, timeoutMs = 10000) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    speak('Sorry, your browser does not support speech recognition.');
    return;
  }
  const r = new SR();
  
  // UPDATED: Use the user's saved language
  r.lang = getUserLanguage();
  r.interimResults = false;
  r.maxAlternatives = 1;
  
  let didFinish = false;
  r.onresult = (ev) => {
    didFinish = true;
    const t = ev.results[0][0].transcript.trim();
    callback(t.toLowerCase());
  };
  r.onerror = (ev) => {
    console.warn('SR error', ev.error);
    if (ev.error !== 'no-speech') {
      speak('Sorry, I had trouble with the microphone. Please try again.');
    }
    callback('');
  };
  r.onend = () => {
    if (!didFinish) callback('');
  };
  try {
    r.start();
    setTimeout(() => {
      try { r.stop(); } catch (e) {}
    }, timeoutMs);
  } catch (e) {
    console.warn('Could not start recognition', e);
  }
}

/* =========================================================================
 * Client-Side Authentication (API Communication)
 * ========================================================================= */

// UPDATED: Now sends language
async function handleRegistration(username, password, language) {
  try {
    const response = await fetch(`${API_URL}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password, language }), // Send language
    });
    const data = await response.json();
    if (!response.ok) {
      speak(data.message || 'Registration failed.');
      return false;
    }
    speak(data.message + ' Please login now.');
    return true;
  } catch (error) {
    console.error('Network or server error:', error);
    speak('Could not connect to the registration server.');
    return false;
  }
}

async function handleLogin(username, password) {
  try {
    const response = await fetch(`${API_URL}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const data = await response.json();
    if (!response.ok) {
      speak(data.message || 'Login failed.');
      return false;
    }
    
    // UPDATED: Save token AND decoded user info
    localStorage.setItem('authToken', data.token);
    const userInfo = parseJwt(data.token);
    if (userInfo) {
      localStorage.setItem('username', userInfo.username);
      localStorage.setItem('userLanguageCode', userInfo.language); // 'en', 'hi', 'te'
      // Convert to speech-recognition standard codes
      const langMap = {
        'en': 'en-US',
        'hi': 'hi-IN',
        'te': 'te-IN'
      };
      localStorage.setItem('userLanguage', langMap[userInfo.language] || 'en-US');
    }

    // Greet user by name
    const welcomeUser = localStorage.getItem('username') || '';
    speak(`Welcome back, ${welcomeUser}.`);
    return true;
  } catch (error) {
    console.error('Network or server error:', error);
    speak('Could not connect to the login server.');
    return false;
  }
}

function logoutUser() {
  localStorage.removeItem('authToken');
  localStorage.removeItem('username');
  localStorage.removeItem('userLanguage');
  localStorage.removeItem('userLanguageCode');
  speak('You have been logged out.');
}

function isLoggedIn() {
  const token = localStorage.getItem('authToken');
  if (!token) return false;
  
  // Check if token is expired
  const userInfo = parseJwt(token);
  if (userInfo && userInfo.exp * 1000 > Date.now()) {
    return true;
  }
  
  // If expired, clear it
  logoutUser();
  return false;
}

/* =========================================================================
 * Page and UI Management
 * ========================================================================= */

const pages = {
  home: document.getElementById('home-page'),
  project: document.getElementById('project-page'),
  login: document.getElementById('login-page'),
  register: document.getElementById('register-page'),
  upload: document.getElementById('upload-page'),
  history: document.getElementById('history-page'),
};

const navButtons = {
  home: document.getElementById('nav-home'),
  project: document.getElementById('nav-project'),
  upload: document.getElementById('nav-upload'),
  history: document.getElementById('nav-history'),
  login: document.getElementById('nav-login'),
  register: document.getElementById('nav-register'),
  logout: document.getElementById('nav-logout'),
};

const voiceNavBtn = document.getElementById('voice-nav-btn');
const logoLink = document.getElementById('logo-home-link');

function updateNavUI() {
  const loggedIn = isLoggedIn();
  navButtons.home.classList.toggle('hidden', !loggedIn);
  navButtons.project.classList.toggle('hidden', !loggedIn);
  navButtons.upload.classList.toggle('hidden', !loggedIn);
  navButtons.history.classList.toggle('hidden', !loggedIn);
  navButtons.logout.classList.toggle('hidden', !loggedIn);
  navButtons.login.classList.toggle('hidden', loggedIn);
  navButtons.register.classList.toggle('hidden', loggedIn);
}

function showPage(name) {
  if (!pages[name]) {
    console.error(`Page "${name}" not found.`);
    return;
  }
  
  // Clear old results
  if (name !== 'upload' && name !== 'history') {
    clearResults();
  }
  // Load history when navigating to that page
  if (name === 'history' && isLoggedIn()) {
      loadHistory();
  }

  activePage = name;
  Object.keys(pages).forEach((k) => pages[k].classList.add('hidden'));
  pages[name].classList.remove('hidden');
  pages[name].setAttribute('tabindex', '-1');
  pages[name].focus();
  updateNavUI();
  playBeep(600, 150);
  
  // UPDATED: Multilingual page announcements
  const navHint = {
    'en': " Say 'help' for commands.",
    'hi': " कमांड के लिए 'सहायता' कहें।",
    'te': " ఆదేశాల కోసం 'సహాయం' అని చెప్పండి."
  };
  const pageTitles = {
    'en': {'home': 'Home page.', 'project': 'About page.', 'login': 'Login page.', 'register': 'Register page.', 'upload': 'Upload page.', 'history': 'History page.'},
    'hi': {'home': 'होम पेज।', 'project': 'अबाउट पेज।', 'login': 'लॉगिन पेज।', 'register': 'रजिस्टर पेज।', 'upload': 'अपलोड पेज।', 'history': 'हिस्ट्री पेज।'},
    'te': {'home': 'హోమ్ పేజీ.', 'project': 'అబౌట్ పేజీ.', 'login': 'లాగిన్ పేజీ.', 'register': 'రిజిస్టర్ పేజీ.', 'upload': 'అప్‌లోడ్ పేజీ.', 'history': 'హిస్టరీ పేజీ.'}
  };
  
  const lang = getLanguageCode();
  const title = (pageTitles[lang] || pageTitles['en'])[name];
  const hint = navHint[lang] || navHint['en'];
  
  speak(title + hint);
}

/* =========================================================================
 * Voice Command Handling (Multilingual)
 * ========================================================================= */

// NEW: Command maps for different languages
const voiceCommands = {
  'en': { 'help': 'help', 'read': 'read page', 'logout': 'logout', 'home': 'home', 'upload': 'upload', 'about': 'about', 'history': 'history', 'login': 'login', 'register': 'register', 'username': 'username', 'password': 'password', 'confirm': 'confirm password', 'submit': 'submit', 'detect': 'detect', 'demo': 'demo' },
  'hi': { 'help': 'सहायता', 'read': 'पेज पढ़ो', 'logout': 'लॉगआउट', 'home': 'होम', 'upload': 'अपलोड', 'about': 'अबाउट', 'history': 'हिस्ट्री', 'login': 'लॉगिन', 'register': 'रजिस्टर', 'username': 'यूजर नेम', 'password': 'पासवर्ड', 'confirm': 'पासवर्ड कन्फर्म', 'submit': 'सबमिट', 'detect': 'डिटेक्ट', 'demo': 'डेमो' },
  'te': { 'help': 'సహాయం', 'read': 'పేజీ చదువు', 'logout': 'లాగ్అవుట్', 'home': 'హోమ్', 'upload': 'అప్‌లోడ్', 'about': 'అబౌట్', 'history': 'హిస్టరీ', 'login': 'లాగిన్', 'register': 'రిజిస్టర్', 'username': 'యూజర్‌నేమ్', 'password': 'పాస్వర్డ్', 'confirm': 'పాస్వర్డ్ నిర్ధారించండి', 'submit': 'సబ్మిట్', 'detect': 'డిటెక్ట్', 'demo': 'డెమో' }
};

function speakHelpMessage() {
  const loggedIn = isLoggedIn();
  const lang = getLanguageCode();
  
  const helpText = {
    'en': { 'global': "Global commands are: 'Read page', 'Help'.", 'loggedIn': "You can say: 'Go to home', 'go to upload', 'go to about', 'go to history', or 'logout'.", 'loggedOut': "You can say: 'Go to login' or 'go to register'." },
    'hi': { 'global': "ग्लोबल कमांड हैं: 'पेज पढ़ो', 'सहायता'।", 'loggedIn': "आप कह सकते हैं: 'होम पर जाओ', 'अपलोड पर जाओ', 'अबाउट पर जाओ', 'हिस्ट्री पर जाओ', या 'लॉगआउट'।", 'loggedOut': "आप कह सकते हैं: 'लॉगिन पर जाओ' या 'रजिस्टर पर जाओ'।"},
    'te': { 'global': "గ్లోబల్ ఆదేశాలు: 'పేజీ చదువు', 'సహాయం'.", 'loggedIn': "మీరు చెప్పవచ్చు: 'హోమ్‌కి వెళ్ళు', 'అప్‌లోడ్‌కి వెళ్ళు', 'అబౌట్‌కి వెళ్ళు', 'హిస్టరీకి వెళ్ళు', లేదా 'లాగ్అవుట్'.", 'loggedOut': "మీరు చెప్పవచ్చు: 'లాగిన్‌కి వెళ్ళు' లేదా 'రిజిస్టర్‌కి వెళ్ళు'."}
  };
  
  let commands = [(helpText[lang] || helpText['en']).global];
  if (loggedIn) {
    commands.push((helpText[lang] || helpText['en']).loggedIn);
  } else {
    commands.push((helpText[lang] || helpText['en']).loggedOut);
  }
  speak(commands.join(' '));
}

function handleVoiceCommand(command) {
  console.log('DEBUG: Voice command heard ->', command);
  if (!command) { return; }
  
  const lang = getLanguageCode();
  const cmdMap = voiceCommands[lang] || voiceCommands['en'];
  const c = command.toLowerCase();

  if (c.includes(cmdMap.help)) { speakHelpMessage(); return; }
  if (c.includes(cmdMap.read)) { readCurrentPageElements(); return; }
  if (c.includes(cmdMap.logout) && isLoggedIn()) { navButtons.logout.click(); return; }

  // Navigation
  let navHandled = false;
  // We check for all page keys
  ['home', 'upload', 'about', 'history', 'login', 'register'].forEach(pageKey => {
    // We check if the command includes the *keyword* for that page
    if (cmdMap[pageKey] && c.includes(cmdMap[pageKey])) {
      const isAuthPage = pageKey === 'login' || pageKey === 'register';
      if (isLoggedIn() && !isAuthPage) {
        speak(pageKey); showPage(pageKey);
      } else if (!isLoggedIn() && isAuthPage) {
        speak(pageKey); showPage(pageKey);
      } else if (isLoggedIn() && isAuthPage) {
        speak('You are already logged in.');
      } else {
        speak('You must be logged in to access that page.');
      }
      navHandled = true;
    }
  });
  if (navHandled) return;

  // Page-specific commands
  let commandHandled = false;
  switch (activePage) {
    case 'login':
      if (c.includes(cmdMap.username)) { commandHandled = true; triggerMicFor('login-username'); }
      else if (c.includes(cmdMap.password)) { commandHandled = true; triggerMicFor('login-password'); }
      else if (c.includes(cmdMap.register)) { commandHandled = true; document.getElementById('to-register').click(); }
      else if (c.includes(cmdMap.submit)) { commandHandled = true; document.querySelector('#login-form button[type="submit"]').click(); }
      break;
    case 'register':
      if (c.includes(cmdMap.username)) { commandHandled = true; triggerMicFor('reg-username'); }
      else if (c.includes(cmdMap.confirm)) { commandHandled = true; triggerMicFor('reg-confirm-password'); }
      else if (c.includes(cmdMap.password)) { commandHandled = true; triggerMicFor('reg-password'); }
      else if (c.includes(cmdMap.login)) { commandHandled = true; document.getElementById('to-login').click(); }
      else if (c.includes(cmdMap.submit)) { commandHandled = true; document.querySelector('#register-form button[type="submit"]').click(); }
      break;
    case 'upload':
      if (c.includes(cmdMap.detect)) { commandHandled = true; document.getElementById('upload-btn').click(); }
      else if (c.includes(cmdMap.demo)) { commandHandled = true; document.getElementById('demo-btn').click(); }
      break;
  }
  if (!commandHandled) {
    speak('Sorry, that command was not recognized.');
  }
}

function startVoiceNavigation() {
  console.log('Starting voice navigation listener...');
  speak('Listening.', {}, () => {
    playBeep(880, 200, () => listenOnce(handleVoiceCommand));
  });
}

function triggerMicFor(fieldId) {
  const micBtn = document.querySelector(`button[data-target="${fieldId}"]`);
  if (micBtn) micBtn.click();
  else {
    let label = document.querySelector(`label[for="${fieldId}"]`);
    speak(`Could not find the microphone button for ${label ? label.textContent : 'that field'}.`);
  }
}

function readCurrentPageElements() {
  const activePageElement = pages[activePage];
  if (!activePageElement) return;
  const interactables = activePageElement.querySelectorAll('button:not([aria-hidden="true"]):not(:disabled), a, input, select');
  if (interactables.length === 0) { speak('There are no interactive elements on this page.'); return; }
  let announcements = [`On this page, you have ${interactables.length} items:`];
  interactables.forEach((el) => {
    let text = el.getAttribute('aria-label') || el.title || el.textContent || el.name;
    let type = 'item';
    if (el.tagName === 'INPUT' || el.tagName === 'SELECT') {
      let label = document.querySelector(`label[for="${el.id}"]`);
      if (label) text = label.textContent;
      type = 'form field for';
    } else {
      type = 'button for';
    }
    announcements.push(`${type} ${text}.`);
  });
  speak(announcements.join(' '));
}

function bindMicButtons() {
  document.querySelectorAll('.mic-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.target;
      const input = document.getElementById(targetId);
      if (!input) return;
      let label = document.querySelector(`label[for="${targetId}"]`);
      let fieldName = label ? label.textContent : 'this field';
      speak(`Please say the value for ${fieldName}`, {}, () => {
        playBeep(880, 200, () => {
          listenOnce((text) => {
            if (!text) { speak('I did not hear anything.'); return; }
            if (input.type === 'password') text = text.replace(/\s/g, '');
            input.value = text;
            speak('The value has been set.');
            input.focus();
          });
        });
      });
    });
  });
}

/* =========================================================================
 * Upload & History Logic
 * ========================================================================= */

const resultsEl = document.getElementById('detection-results');
const videoPlayerEl = document.getElementById('video-player-container');
const audioPlayerEl = document.getElementById('audio-player-container');

function clearResults() {
  resultsEl.textContent = '';
  videoPlayerEl.innerHTML = '';
  audioPlayerEl.innerHTML = '';
}

function showLoading(message) {
  clearResults();
  resultsEl.textContent = message;
}

function showResults(job_id) {
  clearResults();
  const videoUrl = `${API_URL}/results/${job_id}/final_video.mp4`;
  const audioUrl = `${API_URL}/results/${job_id}/final_audio.mp3`;

  // 1. Show Processed Video
  videoPlayerEl.innerHTML = `
    <h3 class="text-lg font-bold text-teal-700 mb-2">Processed Video</h3>
    <video controls muted playsinline class="w-full rounded-lg shadow-md bg-gray-100" src="${videoUrl}" aria-label="Processed video with object detections">
      Your browser does not support the video tag.
    </video>
  `;

  // 2. Show Audio Player
  audioPlayerEl.innerHTML = `
    <h3 class="text-lg font-bold text-teal-700 mb-2">Audio Description</h3>
    <audio controls autoplay class="w-full" src="${audioUrl}" aria-label="Audio description of detected objects">
      Your browser does not support the audio element.
    </audio>
  `;
  
  // 3. Announce success
  speak('Processing complete. The audio description is now playing.');
}

async function handleVideoUpload() {
  const fileInput = document.getElementById('video-input');
  const file = fileInput.files[0];
  if (!file) {
    speak('Please select a video file first.');
    return;
  }

  const token = localStorage.getItem('authToken');
  if (!token) {
    speak('You are not logged in. Please log in to upload.');
    showPage('login');
    return;
  }

  showLoading('Uploading and processing... This may take a moment.');
  const formData = new FormData();
  formData.append('video', file);

  try {
    const response = await fetch(`${API_URL}/upload`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
      },
      body: formData,
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Upload failed.');
    }
    
    // Success! Show the results.
    showResults(data.job_id);

  } catch (error) {
    console.error('Upload failed:', error);
    speak(`Upload failed. ${error.message}`);
    showLoading(`Upload failed. ${error.message}`);
  }
}

async function loadHistory() {
  const token = localStorage.getItem('authToken');
  if (!token) return;

  const historyList = document.getElementById('history-list');
  historyList.innerHTML = '<li>Loading history...</li>';

  try {
    const response = await fetch(`${API_URL}/history`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!response.ok) throw new Error('Failed to fetch history.');

    const items = await response.json();
    if (items.length === 0) {
      historyList.innerHTML = '<li>You have no upload history.</li>';
      return;
    }

    historyList.innerHTML = items.map(item => `
      <li class="p-4 bg-teal-50 rounded-lg shadow-sm border border-teal-100">
        <p class="font-bold text-teal-800">${item.originalName}</p>
        <p class="text-sm text-teal-700 mb-3">${new Date(item.timestamp).toLocaleString()}</p>
        <button data-jobid="${item.job_id}" class="play-history-btn bg-teal-600 text-white py-2 px-4 rounded-full font-bold text-sm hover:bg-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-400">
          Play Results
        </button>
      </li>
    `).join('');

    // Add event listeners to new buttons
    document.querySelectorAll('.play-history-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const jobId = e.target.dataset.jobid;
        showPage('upload'); // Go to upload page
        speak(`Loading results for job ${jobId}.`);
        showResults(jobId); // Show results
      });
    });

  } catch (error) {
    console.error('Failed to load history:', error);
    historyList.innerHTML = `<li>Error loading history: ${error.message}</li>`;
  }
}

function playDemo() {
  clearResults();
  const demoVideoUrl = 'https://placehold.co/1280x720/E6FFFA/38B2AC?text=Demo+Video+Placeholder';
  const demoAudioUrl = `${API_URL}/demo/demo_audio.mp3`;

  // 1. Show Demo Video
  videoPlayerEl.innerHTML = `
    <h3 class="text-lg font-bold text-teal-700 mb-2">Demo Video</h3>
    <video controls muted playsinline class="w-full rounded-lg shadow-md bg-gray-100" src="${demoVideoUrl}" aria-label="Demo video placeholder">
      Your browser does not support the video tag.
    </Vvideo>
  `;

  // 2. Show Demo Audio
  audioPlayerEl.innerHTML = `
    <h3 class="text-lg font-bold text-teal-700 mb-2">Demo Audio Description</h3>
    <audio controls autoplay class="w-full" src="${demoAudioUrl}" aria-label="Demo audio description">
      Your browser does not support the audio element.
    </audio>
  `;
  speak('Playing demo results.');
}


/* =========================================================================
 * Event Listeners and Initialization
 * ========================================================================= */

window.addEventListener('load', () => {
  bindMicButtons();

  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const user = e.target.username.value.trim();
    const pass = e.target.password.value;
    if (await handleLogin(user, pass)) {
      setTimeout(() => showPage('home'), 1000);
    }
  });

  // UPDATED: Now sends language
  document.getElementById('register-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const user = e.target.username.value.trim();
    const pass = e.target.password.value;
    const confirm = e.target['confirm-password'].value;
    const lang = e.target.language.value; // Get language
    
    if (pass !== confirm) { speak('Passwords do not match.'); return; }
    
    if (await handleRegistration(user, pass, lang)) { // Send language
      setTimeout(() => showPage('login'), 1500);
    }
  });

  document.getElementById('to-register').addEventListener('click', () => showPage('register'));
  document.getElementById('to-login').addEventListener('click', () => showPage('login'));
  
  Object.keys(navButtons).forEach(key => {
    const button = navButtons[key];
    if (!button) return; 

    if (key === 'logout') {
      button.addEventListener('click', () => {
        logoutUser();
        showPage('login');
      });
    } else {
      button.addEventListener('click', () => showPage(key));
    }
  });

  logoLink.addEventListener('click', () => {
    if (isLoggedIn()) showPage('home');
    else showPage('login');
  });

  voiceNavBtn.addEventListener('click', startVoiceNavigation);
  document.body.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
    if (e.key.toLowerCase() === 'v') startVoiceNavigation();
    if (e.key.toLowerCase() === 'r') readCurrentPageElements();
  });
  
  document.getElementById('upload-btn').addEventListener('click', handleVideoUpload);
  document.getElementById('demo-btn').addEventListener('click', playDemo);

  // --- Initial Page Load ---
  if (isLoggedIn()) {
    showPage('home');
    const welcomeUser = localStorage.getItem('username') || '';
    speak(`Welcome back, ${welcomeUser}.`);
  } else {
    showPage('login');
    speak('Welcome to Assistive Vision. Please log in or register.');
  }
});

