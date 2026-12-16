# Sargam Pitch Detector

A lightweight, real-time pitch tracker for Hindustani and Western singing practice. It runs entirely in the browser, using the microphone, Web Audio API, a JavaScript implementation of YIN, and an HTML Canvas pitch-history graph. No server-side audio processing, external JavaScript libraries, or machine-learning models are required.

**Live application:** [shrikantjoshi.github.io/pitch/](https://shrikantjoshi.github.io/pitch/)

This documentation describes the Build 8 implementation. The actual running build number is supplied by the service worker and displayed in the About dialog.

## Contents

- [Features and usage](#features-and-usage)
- [Running and installing the app](#running-and-installing-the-app)
- [Architecture](#architecture)
- [Configuration and tuning constants](#configuration-and-tuning-constants)
- [YIN pitch detection algorithm](#yin-pitch-detection-algorithm)
- [Modifications and octave-error correction](#modifications-and-octave-error-correction)
- [Musical notation and pitch accuracy](#musical-notation-and-pitch-accuracy)
- [Pitch history and Tuner](#pitch-history-and-tuner)
- [Alternative pitch detection algorithms](#alternative-pitch-detection-algorithms)
- [Suggested tuning profiles](#suggested-tuning-profiles)
- [Version management and PWA updates](#version-management-and-pwa-updates)
- [Limitations and troubleshooting](#limitations-and-troubleshooting)
- [Technical references](#technical-references)

## Features and usage

- Real-time fundamental frequency (F0) estimation in Hz.
- Hindustani Sargam or Western chromatic notation, including octave information.
- Configurable Sa and octave; default Madhya Sa is C#3 (138.59 Hz at A4 = 440 Hz).
- Scrolling pitch history, with three saptaks by default and automatic expansion for notes outside that range.
- Graph-first responsive layout for desktop and mobile. The Tuner is collapsed by default; the gear icon opens Settings and `?` opens About.
- Distinct grid lines for Sa, shuddha swaras, and komal/tivra swaras.
- Optional, audio-supported octave-error correction with Light, Medium and Strong settings.
- Tuner with detected frequency, nearest musical note, target frequency and sharp/flat deviation in cents.
- Offline PWA support, user-controlled updates and a single build-version constant.

Press **Start** to enable the microphone and sing or hum. Press **Stop** to release the microphone and freeze the graph. Use **Tuner** to show or hide the numerical readings. Open **Settings** to adjust the tonic, tuning, sensitivity, pitch stability, or graph duration. Use headphones for accompaniment when possible.

Microphone startup is manual. No audio recording or uploading is performed by the application. Only derived pitch samples are retained in memory for the scrolling graph.

## Running and installing the app

### Repository files

```text
pitch/
├── index.html          # All UI, CSS, signal processing and application logic
├── service-worker.js   # Build version, offline cache and update protocol
├── manifest.json       # PWA identity, icons, scope and launch behavior
├── icon-192.png        # Standard application icon
├── icon-512.png        # High-resolution application icon
└── README.md           # This documentation
```

The README is not part of the application cache. No package installation or build step is needed.

### Local development

From the repository directory:

```bash
python3 -m http.server 8000
```

Open <http://localhost:8000/> in a recent browser. Python is only serving static files; it is not involved in pitch detection.

Opening `index.html` directly may also work for microphone access depending on browser permissions, but service-worker installation and offline caching require a supported secure context, normally HTTPS or localhost. To test from a phone, use the HTTPS deployment rather than a plain HTTP address on the Mac's local network.

### PWA installation

Open the hosted application in the browser. On Mac Chrome, use the install icon or the browser's **Install page as app** menu. On macOS Safari (Sonoma or later), use **File → Add to Dock**. On Android Chrome, use **Install app** / **Add to Home screen**. On iPhone Safari, use **Share → Add to Home Screen** and enable opening as a web app if offered. Menu labels vary by OS and browser version.

After a successful initial load and service-worker cache installation, the app can operate offline, subject to browser storage and microphone permissions. The same files serve the normal website and the installed PWA.

## Architecture

```text
Microphone (getUserMedia)
          │
          ▼
AudioContext + AnalyserNode (time-domain samples)
          │
          ▼
prepareSamples()
  Recent audio window → block-average downsampling → DC removal → RMS
          │
          ▼
Silence gate
          │
          ▼
detectPitchDetails()
  YIN difference → normalization → period selection → interpolation
  Primary pitch + optional alternative minima
          │
          ▼
OctaveTracker.process()
  Targeted octave correction, confirmation, and backdating
          │
          ├───────────────────┐
          ▼                   ▼
Pitch history             Median stabilization
Continuous frequency      (Tuner only)
          │                   │
          ▼                   ▼
Fractional MIDI axis      Nearest note + cents
Canvas graph              Tuner readout
```

The audio pipeline is independent of the selected notation. Sa, Western note names, reference tuning and saptak labels are presentation/conversion settings, not inputs to YIN. The analyser is not connected to the audio output, avoiding direct microphone feedback.

## Configuration and tuning constants

Most developer-adjustable values are in the `Configuration` section of `index.html`. Some secondary values are currently inline in the functions listed below. Defaults in this document are taken from the Build 8 source, not hypothetical recommended values.

### 1. Pitch detection parameters (`index.html`)

```javascript
const MIN_FREQ = 55;
const MAX_FREQ = 1500;
const ANALYSIS_MS = 50;
const YIN_THRESHOLD = 0.17;
const ANALYSIS_SECONDS = 0.09;
```

| Constant | Default | Meaning and tuning guidance |
| --- | --- | --- |
| `MIN_FREQ` | `55` Hz | Lowest intended detectable F0 (A1). Determines the longest candidate period. Raising it reduces computation and can exclude low-octave errors, but also excludes genuine low notes. |
| `MAX_FREQ` | `1500` Hz | Highest intended detectable F0 (about F#6). Lower it to reject out-of-range high pitches. It limits the candidate search, not the display range. |
| `ANALYSIS_MS` | `50` ms | Minimum interval between analyses, approximately 20 readings/sec. Smaller values provide more temporal detail but increase CPU usage. Actual cadence is constrained by `requestAnimationFrame` and processing time. |
| `YIN_THRESHOLD` | `0.17` | Maximum normalized mismatch used to locate the first acceptable primary period. Lower values are stricter; higher values accept less-periodic frames. Neither direction guarantees fewer octave errors. |
| `ANALYSIS_SECONDS` | `0.09` s | Recent audio window length (90 ms). Longer windows improve the evidence for low, sustained notes but can blur rapid changes; shorter windows improve temporal locality but can become unreliable at low pitches. |

`MIN_FREQ` and `MAX_FREQ` must be positive and `MIN_FREQ < MAX_FREQ`. A useful window must contain multiple periods of the lowest intended note. The implementation also caps the maximum lag to approximately half the analysis-window length, so shortening the window can implicitly exclude low frequencies even if `MIN_FREQ` is unchanged.

At the default Sa = C#3, the three-octave graph covers approximately 69.30–554.37 Hz. The default detector range intentionally extends beyond the initial graph. Narrowing the range to an individual singer's usable range can be helpful, but setting a range too narrowly will lose valid notes rather than necessarily fix all octave errors.

### 2. Octave-error correction (`index.html`)

```javascript
const OCTAVE_CORRECTION_ENABLED = true;
const OCTAVE_DEFAULT_STRENGTH = 'medium';
const OCTAVE_TOLERANCE_CENTS = 100;
const OCTAVE_CONFIRM_MS = 120;
const OCTAVE_CONFIRM_LIGHT_MS = 60;
const OCTAVE_CONFIRM_STRONG_MS = 200;
const OCTAVE_RESET_SILENCE_MS = 150;
const OCTAVE_ALT_MAX_YIN = 0.25;
const OCTAVE_ALT_MAX_DELTA = 0.12;
```

| Constant | Default | Meaning and tuning guidance |
| --- | --- | --- |
| `OCTAVE_CORRECTION_ENABLED` | `true` | Initial setting for the octave tracker. Set to `false` to default to original single-frame YIN history. The Tuner still uses median smoothing. |
| `OCTAVE_DEFAULT_STRENGTH` | `'medium'` | Initial preset: `'light'`, `'medium'`, or `'strong'`. |
| `OCTAVE_TOLERANCE_CENTS` | `100` | A jump is suspicious when its absolute size is within 100 cents of 1200 (1100–1300 cents). Also limits how close an alternative is to the octave-folded reading. Wider values catch less-exact octave errors but risk treating valid musical jumps as errors. |
| `OCTAVE_CONFIRM_MS` | `120` ms | Medium preset. A same-direction suspicious run must persist this long before accepting the new octave. |
| `OCTAVE_CONFIRM_LIGHT_MS` | `60` ms | Light preset: faster acceptance of octave changes, less suppression of short octave errors. |
| `OCTAVE_CONFIRM_STRONG_MS` | `200` ms | Strong preset: greater suppression of brief errors, but greater risk of suppressing genuine short octave notes. |
| `OCTAVE_RESET_SILENCE_MS` | `150` ms | Base elapsed time without a raw voiced detection before resetting the continuity anchor. Effective reset also depends on analysis cadence (see below). |
| `OCTAVE_ALT_MAX_YIN` | `0.25` | Absolute mismatch ceiling for collecting alternative local YIN minima. Increase cautiously: it permits weaker alternatives. |
| `OCTAVE_ALT_MAX_DELTA` | `0.12` | Maximum additional mismatch relative to the primary candidate. An alternative must satisfy both this relative limit and the absolute limit above. |

`OCTAVE_CONFIRMATIONS` maps the three preset names to their constants. The dropdown in Settings controls which preset is used. Both the enabled flag and selected preset are persisted locally; a saved preference overrides the source defaults.

Confirmation is measured by elapsed time from the first suspicious frame, not by an exact frame count. For regularly spaced 50 ms analyses, a 120 ms setting would be confirmed on the first eligible frame at about 150 ms after that first suspicious frame. Browser scheduling, audio window length, and interrupted detections affect the actual timing.

### 3. Graph dimensions and grid styles (`index.html`)

```javascript
const GRAPH_HEIGHT_PX = 0;
const GRAPH_SEMITONE_PX = 0;
const GRAPH_MIN_SEMITONE_PX = 12;
const SHUDDHA_LINE_COLOR = '#58799b';
const SHUDDHA_LINE_DASH = [7, 4];
const ALTERED_LINE_COLOR = '#253648';
const ALTERED_LINE_DASH = [3, 4];
const SHUDDHA_OFFSETS = new Set([2, 4, 5, 7, 9, 11]);
const MAX_HISTORY_SECONDS = 60;
```

| Constant | Default | Purpose |
| --- | --- | --- |
| `GRAPH_HEIGHT_PX` | `0` | Use remaining viewport height. A positive value caps the graph shell at that many CSS pixels; it cannot force the viewport to exceed available screen space. |
| `GRAPH_SEMITONE_PX` | `0` | Automatically size the distance between adjacent semitones. A positive value forces that distance in CSS pixels. |
| `GRAPH_MIN_SEMITONE_PX` | `12` | Minimum automatic spacing. Below the height needed for this spacing, the canvas becomes vertically scrollable. Applies only to automatic spacing. |
| `SHUDDHA_LINE_COLOR` | `'#58799b'` | Blue-gray grid for Re, Ga, Ma, Pa, Dha and Ni. |
| `SHUDDHA_LINE_DASH` | `[7, 4]` | Dash length and gap in CSS pixels for those lines. |
| `ALTERED_LINE_COLOR` | `'#253648'` | Darker grid for komal re, ga, dha, ni and tivra Ma. Also used for ordinary Western semitone lines. |
| `ALTERED_LINE_DASH` | `[3, 4]` | Shorter dash and gap for the altered/ordinary lines. |
| `SHUDDHA_OFFSETS` | `2, 4, 5, 7, 9, 11` | Fixed semitone offsets relative to Sa. Sa (offset 0) is styled separately. These define the musical mapping; they are not accuracy controls. |
| `MAX_HISTORY_SECONDS` | `60` s | Retention time for pitch samples while analyzing (plus 1 s of buffer). Separate from the visible duration. |

In automatic mode, `drawGraph()` calculates:

```javascript
const axisPadding = 40;
const semitonePx = GRAPH_SEMITONE_PX > 0 ? GRAPH_SEMITONE_PX :
  Math.max(GRAPH_MIN_SEMITONE_PX,
           Math.floor((graphShell.clientHeight - axisPadding) / 36));
```

Three octaves occupy 36 intervals (37 boundary-inclusive note lines). The required canvas height is approximately `36 * semitonePx + 40`. At 12 px per semitone this is 472 px; at 21 px it is 796 px. The canvas may be taller than the graph viewport, in which case scroll vertically. Automatic spacing is based on 36 intervals even when the actual pitch range expands, so additional notes do not compress the original saptaks.

For a taller desktop graph with fixed spacing, for example:

```javascript
const GRAPH_HEIGHT_PX = 840;
const GRAPH_SEMITONE_PX = 21;
const GRAPH_MIN_SEMITONE_PX = 12;
```

For an app shared across desktops and phones, the default automatic sizing is generally preferable. The graph shows only selected labels when spacing is too tight to fit all text, while still drawing every semitone line and labeling Sa/C boundaries.

Sa's solid line (`#39896b`) and its label (`#65e5ad`) are set inside `drawGraph()`. Western C lines are solid `#496177`. The pitch trace is `#65e5ad` with 2 px stroke width. These are separate from the shuddha/altered line constants.

### 4. Reference tuning, notation and preferences

| Source value | Default | Meaning |
| --- | --- | --- |
| `referenceA` | `440` Hz | Western A4 tuning. The Settings dropdown offers 432, 440 and 442 Hz. Affects the note targets and the graph's Hz-to-note conversion, not detected F0. |
| `DEFAULT_NOTATION` | `'hindustani'` | Initial notation. Set `'western'` to default to Western note labels. |
| `DEFAULT_SA_MIDI` | `49` | Default Madhya Sa = C#3. MIDI number 60 is C4, 69 is A4. |
| `NOTE_NAMES` | C through B | Ordered chromatic pitch-class names. Preserve ordering and length. |
| `SWARAS` | Sa through Ni | The 12 ordered swaras and their descriptive names. Preserve semitone order. |
| `NOTATION_STORAGE_KEY` | `sargam-pitch:notation:v1:` + app path | Stores notation and Sa MIDI number in `localStorage`. |
| `OCTAVE_STORAGE_KEY` | `sargam-pitch:octave:v1:` + app path | Stores the octave-correction preference and preset. |

For a different default Sa, use the formula `12 * (octave + 1) + pitchClass`, where C = 0 and C# = 1. Examples: C3 = 48; D3 = 50; F#3 = 54; C#4 = 61. The UI offers octaves 1–6 (MIDI 24–95). The Sa controls are populated from the selected/saved MIDI value, so changing `DEFAULT_SA_MIDI` is sufficient for new users.

The `v1` in storage keys denotes the preference schema, **not the application build number**. Do not increment these keys for normal releases; doing so would prevent the app from finding the user's existing preferences. The path suffix separates installations in different site directories and normalizes `index.html` to the directory URL.

### 5. UI-controlled defaults

| Control in `index.html` | Default | Allowed values / notes |
| --- | --- | --- |
| `#sensitivity` | `50` | Slider 0–100. Controls the silence gate, not hardware microphone gain. |
| `#reference` | `440` | 432, 440 or 442 Hz. Keep the selected HTML option and initial `referenceA` consistent when changing the source default. |
| `#notation`, `#saNote`, `#saOctave` | Hindustani, C#, 3 | Initialized from saved preferences or the JavaScript defaults above. |
| `#duration` | `10` s | 5, 10, 20, 30 or 60 seconds. To support longer visible windows, add options and increase `MAX_HISTORY_SECONDS` accordingly. |
| `#octaveCorrection`, `#octaveStrength` | Enabled, Medium | Initialized from the saved preferences or octave constants. |
| `#currentPitch` | Hidden | Tuner starts collapsed; the toolbar button toggles it. |

In Build 8, **only notation, Sa (including octave), and octave-correction preferences are saved by the app**. Sensitivity, reference tuning, graph duration and Tuner visibility return to their defaults on reload. Pitch history is not persisted.

### 6. Additional inline tuning values

These are not currently named top-level configuration constants. Search the indicated function to find them. They are included here for developers who want finer control.

| Function / location | Existing value or expression | Effect / considerations |
| --- | --- | --- |
| `prepareSamples()` | `Math.round(sampleRate / 22050)` (minimum 1) | Integer downsampling factor; 44.1 kHz becomes 22.05 kHz and 48 kHz becomes 24 kHz. A lower target reduces CPU work but can reduce accuracy and introduce aliasing. |
| `startMicrophone()` | `fftSize` clamped to 2048–32768, next power of 2 at least `sampleRate * ANALYSIS_SECONDS` before clamping | Size of the Web Audio time-domain buffer. Despite the API property name, no FFT spectrum is used for detection. If the requested audio window exceeds buffer capacity, only available samples can be analyzed. |
| `startMicrophone()` | `channelCount: {ideal:1}`; `echoCancellation:false`, `noiseSuppression:false`, `autoGainControl:false` | Requests mono input and avoids voice-call processing that could distort musical sound. Actual browser/device behavior may vary. |
| `analyze()` | `0.003 * 10**((50 - sensitivity)/50)` | Minimum RMS signal amplitude. Increasing sensitivity reduces the gate; 0 → 0.03, 50 → 0.003, 100 → 0.0003. Lower base value detects quieter signals but admits more noise. |
| `analyze()` | `Math.max(rms, 1e-6)`; `(db + 65)/65 * 100` | Mic level display: maps roughly −65 to 0 dBFS to 0–100%, with clipping. Does not affect pitch acceptance. |
| `frame()` | `ms-lastAnalysis >= ANALYSIS_MS-1` | 1 ms scheduling allowance. Graph drawing occurs on each animation frame while running. |
| `detectPitchDetails()` | `minLag >= 2`; `maxLag <= floor(N/2)-2` | Bounds the lag search and leaves space for interpolation. Keep array and window constraints consistent. |
| `detectPitchDetails()` | `1e-12` | Numerical guards against division by zero or unstable interpolation. Not a musical tuning control. |
| `candidateAt()` inside `detectPitchDetails()` | Offset clamped to `[-1, 1]`; accepted F0 between `MIN_FREQ * 0.995` and `MAX_FREQ * 1.005` | Refines period by at most one sample and permits a small 0.5% margin near frequency boundaries. |
| `OctaveTracker.process()` | `Math.max(OCTAVE_RESET_SILENCE_MS, 2.5 * ANALYSIS_MS)` | Effective reset interval. Prevents a too-short silence reset relative to analysis cadence. |
| `OctaveTracker.process()` | `anchorDistance <= 2 * OCTAVE_TOLERANCE_CENTS` | Secondary alternative-candidate constraint relative to previous accepted pitch. |
| `OctaveTracker.process()` | `candidate.mismatch + 0.001*(foldedDistance + anchorDistance)` | Alternative-candidate score; lower is better. Increasing the weight favors pitch continuity over waveform mismatch. |
| `OctaveTracker.process()` | `confirmMs - 1e-6` | Floating-point comparison tolerance for elapsed confirmation time. |
| `analyze()` | `smooth.length > 3` | Keep up to three readings for Tuner median. A larger window stabilizes the readout but can add lag. Not used for graph filtering. |
| `analyze()` | `> 70` cents | Clear Tuner smoothing on a substantial change between corrected readings, allowing quick note transitions. |
| `updateReadouts()` | `Math.abs(cents) <= 5` | Green in-tune tolerance, ±5 cents. For more forgiving practice, try 10 cents. The reference frequency itself does not change. |
| CSS `.zone` | `left:45%; width:10%` | Green region of the ±50-cent Tuner scale. If tolerance becomes 10 cents, set `left:40%; width:20%`. |
| `updateReadouts()` | Needle clamped to `[-50, 50]` cents | Maps nearest-note deviation to the horizontal 0–100% indicator. Keep tick labels consistent if changing the scale. |
| `appendPitch()` | `MAX_HISTORY_SECONDS + 1` s | Keeps a one-second extra history buffer. |
| Initialization and `resetGraphRange()` | `saMidi - 12`, `saMidi + 24` | Default graph boundaries relative to Madhya Sa; both locations must agree if changing the number of displayed octaves. Western mode also uses this base range. |
| `drawGraph()` | 36 intervals; 40 px padding (13 top, 27 bottom) | Auto-spacing assumptions. Adjust the divisor as well if deliberately changing the default range from three octaves. |
| `drawGraph()` | `Math.min(devicePixelRatio || 1, 3)` | Caps backing canvas pixel density. Lower to reduce memory/graphics cost on high-DPI phones. |
| `drawGraph()` | Labels 10–14 px; `ceil((noteFont+2)/semitonePx)` | Suppresses overlapping note labels at small spacing. Sa/C boundaries always shown. |
| `drawGraph()` | 1, 2, 5, or 10 s tick step | Time-grid intervals for the supplied duration choices. Review when adding longer/custom durations. |
| `drawGraph()` | `3.5 * ANALYSIS_MS/1000` s | Break the pitch trace if consecutive timestamps are too far apart; avoids drawing across long scheduling interruptions. Null pitch always breaks the trace. |
| `drawGraph()` | `cutoff - 0.2` s | Includes a small extra lead-in for drawing across the left plot boundary. |

CSS also controls the mobile breakpoints (600 px and 345 px), toolbar sizes, dialog dimensions, Tuner height limits, and safe-area padding. These are UI layout choices, not signal-processing parameters.

### 7. PWA version and update timing

The **only build number to edit** is at the top of `service-worker.js`:

```javascript
const APP_VERSION = '8';
```

`CACHE_NAME` is derived from the service-worker scope and `APP_VERSION`; the About box queries the worker rather than keeping a second hardcoded number. See [Version management and PWA updates](#version-management-and-pwa-updates) for the release procedure.

Other related values are in the second `<script>` block in `index.html`:

| Location | Value | Meaning |
| --- | --- | --- |
| `queryVersion()` | `1800` ms | Timeout for the `GET_VERSION` message to a worker; old workers may not implement it. |
| `applyUpdate()` | `15000` ms | Timeout while waiting for explicitly requested activation. If it does not complete, the app offers a retry or reopen. |
| Final `setInterval()` | `5 * 60 * 1000` ms | Check for updates every five minutes while the document is visible. |
| `initialize()` | `updateViaCache: 'none'` | Requests service-worker script updates without using the browser's HTTP cache for the worker/imports. |
| Service worker `APP_URLS` | `index.html`, `manifest.json`, both PNG icons | Required app-shell files cached at install. Add new required offline resources here if the project gains additional runtime files. |

## YIN pitch detection algorithm

YIN is a fundamental-frequency estimator introduced by Alain de Cheveigné and Hideki Kawahara in 2002 ([1](#technical-references)). It is designed around the repetition of a periodic waveform rather than the amplitude of a single spectral peak. This is useful for singing because the fundamental need not be the strongest harmonic.

For a waveform with fundamental frequency `f0`, the period is `T = 1/f0`. At sampling rate `Fs`, that period is `tau = Fs/f0` samples. For Sa = C#3 at 138.59 Hz and an effective sample rate of 24 kHz, the period is about 173.17 samples (7.22 ms).

### Step 1 — Audio collection and preprocessing

`startMicrophone()` obtains a media stream and creates a Web Audio analyser. `frame()` uses `requestAnimationFrame` to drive the UI and `ANALYSIS_MS` to limit pitch calculations. The analyser supplies floating-point time-domain samples through `getFloatTimeDomainData()`.

`prepareSamples()` selects up to the latest `ANALYSIS_SECONDS` of input, averages adjacent groups of samples and decimates by the integer factor. It subtracts the mean to remove the DC component and computes the root mean square (RMS) amplitude. With defaults at 48 kHz, approximately 4320 input samples become 2160 samples at 24 kHz. The box-average is a lightweight anti-aliasing measure, not a high-quality resampling filter.

```text
rms = sqrt(sum(x[i]^2) / N)     after DC removal
silence = 0.003 * 10^((50 - sensitivity) / 50)
```

If RMS falls below the threshold, no YIN calculation is performed; the frame has no detected pitch. High RMS alone does not imply a pitched sound.

### Step 2 — Search candidate periods

`detectPitchDetails()` uses the effective (downsampled) sample rate:

```javascript
const minLag = Math.max(2, Math.floor(sampleRate / MAX_FREQ));
const maxLag = Math.min(Math.ceil(sampleRate / MIN_FREQ),
                        Math.floor(samples.length / 2) - 2);
const width = samples.length - maxLag - 1;
```

At 24 kHz with the default range, the nominal candidate lags are 16–437 samples. The code computes one additional lag for interpolation, and uses the same comparison width for every lag. If no valid lag range exists, it returns `null`.

### Step 3 — Squared difference function

For each lag `tau`, compare the signal with a delayed copy of itself and sum the squared differences over a fixed window `W`:

$$
d(\tau)=\sum_{j=0}^{W-1}(x_j-x_{j+\tau})^2
$$

At a full period the waveforms are similar, so the difference is small. Multiples of that period can also produce deep minima.

```javascript
for (let lag = 1; lag <= maxLag + 1; lag++) {
  let difference = 0;
  for (let i = 0; i < width; i++) {
    const delta = samples[i] - samples[i + lag];
    difference += delta * delta;
  }
  // Normalize this difference as shown below.
}
```

This direct implementation has time cost approximately `O(W * maxLag)` per analysis and uses a small `O(maxLag)` YIN buffer. At default parameters after 48-to-24 kHz decimation, it compares roughly 754,000 sample pairs per analysis; this is an approximate operation count, not a measured runtime.

### Step 4 — Cumulative mean normalized difference function (CMNDF)

Small delays can have small raw differences just because adjacent audio samples are similar. Normalization compares each difference with the mean of preceding nonzero-lag differences:

$$
d'(\tau)=\frac{\tau\,d(\tau)}{\sum_{k=1}^{\tau}d(k)}
$$

For zero lag, define `d'(0) = 1`. The code accumulates the denominator while calculating the difference, avoiding a separate full raw-difference array:

```javascript
runningSum += difference;
yin[lag] = runningSum > 1e-12
  ? difference * lag / runningSum
  : 1;
```

The result is a dimensionless normalized mismatch. Values near zero suggest high periodic agreement; values may exceed 1. A threshold of 0.17 is **not** a calibrated 83% probability of correct detection.

### Step 5 — Choose the first sufficiently deep minimum

Starting at `minLag`, the code finds the first lag for which `yin[lag] < YIN_THRESHOLD`, then follows the decreasing curve to the local trough (or the search boundary). If nothing crosses the threshold within the search range, the app returns `null` rather than guessing a pitch from the global minimum.

For a stable 138.59 Hz signal, low mismatch may occur around 173.17, 346.34 and 519.51 samples. They correspond to 138.59 Hz, 69.30 Hz and 46.20 Hz. Choosing the first suitable minimum helps avoid selecting an unnecessarily long period and producing a subharmonic error. However, dominant harmonics, noise and voice transitions can still make the wrong minimum cross the threshold first.

This is a simplified framewise YIN implementation, not every refinement described in the original paper.

### Step 6 — Parabolic interpolation

The initial lag is an integer. For finer frequency resolution, `candidateAt()` fits a local parabola through the selected normalized difference value `b` and its neighbors `a` and `c`:

$$
\delta=\frac{a-c}{2(a-2b+c)},\qquad \hat{\tau}=\tau+\delta
$$

The implementation uses zero offset when the denominator is not sufficiently positive, otherwise clamps the offset to ±1 sample. The estimated frequency is:

$$
f_0=\frac{F_s}{\hat{\tau}}
$$

For example, `24000 / 173.17 ≈ 138.59 Hz`. The result is checked for finiteness and the allowed frequency bounds. The candidate also retains `mismatch: b`, the normalized difference at the integer trough, for the octave-correction stage.

Interpolation improves estimates between sample lags, but does not remove the effects of noise, nonstationary pitch or limited window length.

## Modifications and octave-error correction

### Why octave errors occur

A human voice is not a pure sine wave. Its spectrum contains the fundamental plus harmonics at approximately 2, 3, 4, ... times that frequency. The relative harmonic amplitudes change with vowel, vocal register and microphone position. A dominant second harmonic may cause a pitch detector to select half the true period (twice the true frequency). Conversely, selecting a period twice as long gives half the true frequency. Noise, mixed sound sources and rapidly changing pitches complicate the decision further.

For example, a sustained Madhya Sa at 138.59 Hz may briefly appear as 277.18 Hz (Taar Sa) or 69.30 Hz (Mandra Sa). Both errors are roughly 1200 cents away from the intended pitch. Because the graph plots continuous pitch, these errors are particularly visible.

### Extensions to basic YIN

The app retains a deterministic, framewise YIN detector and adds application-specific processing before and after it:

| Stage | Modification | Reason |
| --- | --- | --- |
| Audio capture | Request mono input with communication-oriented audio processing disabled | Preserve the musical waveform as much as possible. |
| Preprocessing | Short audio window, block averaging/downsampling, DC removal, RMS silence gate | Reduce computation and avoid detecting pitch in very quiet input. |
| Period search | Configurable F0 bounds and bounded lag/window lengths | Restrict work to the expected frequency range. |
| Primary selection | Reject a frame if no acceptable YIN minimum is found | Prefer a missing value to an unsupported pitch estimate. |
| Interpolation | Parabolic refinement and numerical/range guards | Obtain fractional-period estimates safely. |
| Candidate collection | Retain additional acceptable local minima from the same YIN curve | Recover useful alternatives without running YIN a second time. |
| Temporal tracking | Target jumps near ±1200 cents, evaluate alternatives, confirm sustained changes, reset after silence | Reduce transient octave errors without imposing a general low-pass filter on the graph. |
| History | Backdate confirmed octave changes and retain fractional frequencies | Preserve their original frame timestamps and ordinary pitch variation. |
| Tuner | Three-reading median with a large-change reset | Stabilize the numerical display independently of the graph. |

### Alternative YIN candidates

When octave correction is enabled, `detectPitchDetails()` returns a primary result and a list of alternative candidates. Each alternative must be a local minimum of the already computed normalized difference curve, within the search bounds and the frequency range. Its mismatch must satisfy:

```javascript
const limit = Math.min(OCTAVE_ALT_MAX_YIN,
                       primary.mismatch + OCTAVE_ALT_MAX_DELTA);
```

At the default settings, a primary mismatch of 0.04 allows alternatives with mismatch up to 0.16; a primary mismatch of 0.15 allows alternatives up to 0.25. These are heuristic quality gates, not posterior probabilities. The primary candidate still uses the original `YIN_THRESHOLD`.

The tracker does **not** simply invent a frequency by dividing or multiplying the primary pitch by two. A corrected frequency must come from a supported alternative minimum.

### Stateful octave tracker

`OctaveTracker` maintains an accepted pitch anchor, the timestamp of the last raw voiced detection, and a pending run of suspicious points. `process()` receives a new detection and a reference to its corresponding history point. The implementation proceeds as follows:

1. **Disabled mode:** return the primary YIN frequency unchanged and reset tracking state. No alternative search is needed in `analyze()`.
2. **Reset after a gap:** if elapsed time since the last raw voiced frame reaches `max(OCTAVE_RESET_SILENCE_MS, 2.5 * ANALYSIS_MS)`, reset the anchor and pending run. At the defaults this is 150 ms. A frame with no raw pitch also clears any pending run immediately.
3. **Normal movement:** compute `jump = 1200 * log2(raw / anchor)`. If there is no anchor, or `abs(abs(jump) - 1200) > OCTAVE_TOLERANCE_CENTS`, accept the primary frequency, update the anchor and clear the pending run.
4. **Suspicious octave jump:** start or continue a pending run with the sign of the jump. Temporarily fold the raw pitch toward the previous octave using `folded = raw / 2**direction`, where direction is +1 for an upward jump and −1 for a downward jump. This folded value is used only as a search target.
5. **Audio-supported provisional correction:** choose an alternative YIN candidate whose distance from the folded pitch is at most `OCTAVE_TOLERANCE_CENTS` and whose distance from the anchor is at most twice that tolerance. Rank eligible candidates by:

   ```javascript
   cost = candidate.mismatch + 0.001 * (foldedDistance + anchorDistance);
   ```

   Use the lowest-cost candidate and update the anchor to it. If no candidate qualifies, plot a gap instead of fabricating a frequency. Retain both the original raw estimate and the history-point reference while the run is pending.

6. **Confirm a sustained octave change:** when a consecutive same-direction suspicious run has lasted at least the selected confirmation duration, restore the original raw frequencies to all its provisional history points, accept the new pitch, update the anchor and clear the pending run. This backdating avoids shifting the displayed start of a genuine octave transition forward by the confirmation delay.

A normal pitch change or a null detection cancels the pending run; any provisional corrections or gaps from an unconfirmed run remain in the graph. The tracker is also reset when the microphone starts or stops, the graph is cleared, or the correction settings change. Changing the correction setting does not retrospectively reprocess earlier audio or history.

### Worked example

Assume the accepted pitch is near 138.6 Hz. The following is an illustrative sequence with 50 ms frame spacing and Medium confirmation (120 ms). It assumes suitable alternatives exist in the suspicious frames where shown.

| Time | Raw YIN | Provisional graph value | Explanation |
| ---: | ---: | ---: | --- |
| 0 ms | 138.6 Hz | 138.6 Hz | Establish anchor. |
| 50 ms | 277.4 Hz | 138.7 Hz | Isolated upward octave jump; supported alternative. |
| 100 ms | 138.8 Hz | 138.8 Hz | Normal pitch resumes; previous correction remains. |
| 150 ms | 69.4 Hz | 138.8 Hz | Isolated downward octave jump; supported alternative. |
| 200 ms | 139.0 Hz | 139.0 Hz | Normal pitch resumes. |
| 250 ms | 277.2 Hz | Corrected value or gap | New suspicious run begins. |
| 300 ms | 277.5 Hz | Corrected value or gap | Run persists for 50 ms. |
| 350 ms | 277.1 Hz | Corrected value or gap | Run persists for 100 ms. |
| 400 ms | 277.3 Hz | 277.3 Hz | Run persists for 150 ms; accept new octave and restore the raw values at 250, 300 and 350 ms. |

### Correction strengths and trade-offs

| Setting | Confirmation duration | Best starting use |
| --- | ---: | --- |
| Off | None | Inspect original YIN behavior or compare tracking methods. |
| Light | 60 ms | Fast taan, murki or intentional short octave jumps. |
| Medium (default) | 120 ms | General singing practice and alaap. |
| Strong | 200 ms | Sustained swara practice with distracting octave spikes. |

Ordinary pitch changes are not subject to this octave-specific confirmation delay. However, this is a heuristic continuity tracker, not proof of the singer's true note. A sustained false octave can be accepted, a brief real octave jump can be suppressed, and jumps outside the tolerance (including two-octave errors) are not explicitly handled. If the primary YIN detector returns no pitch, the app cannot recover a candidate in that frame using this tracker. The graph can temporarily change when a pending run is confirmed.

The approach is inspired by the general benefit of retaining multiple pitch candidates, as in pYIN, but it is **not pYIN**: it uses neither a probability distribution over YIN thresholds nor a hidden Markov model/Viterbi decoder.

## Musical notation and pitch accuracy

### Frequency to Western note

The app uses the equal-tempered scale, with reference A4 (`referenceA`) at 440 Hz by default. For measured frequency `f`:

$$
m=69+12\log_2(f/A4)
$$

Here `m` is a fractional MIDI pitch. Round it to the nearest integer `n` to identify a note. The Western note name is obtained from `NOTE_NAMES[n mod 12]`, and its octave from `floor(n/12) - 1`.

The graph deliberately uses the **fractional** value `m`, so small deviations, vibrato and glides remain visible instead of being quantized to the nearest semitone.

### Western note to Hindustani swara

Hindustani notation is relative to a freely chosen tonic Sa. The user chooses its Western pitch class and octave, represented by `saMidi`. The mapping is:

```javascript
const relative = Math.round(midi) - saMidi;
const index = ((relative % 12) + 12) % 12;
const octave = Math.floor(relative / 12);
```

The normalized modulo operation also handles notes below Sa. The `SWARAS` array is ordered by semitone offsets, as shown below for the default Madhya Sa = C#3.

| Offset | Swara | Type | Western note | Approx. Hz (A4 = 440) |
| ---: | --- | --- | --- | ---: |
| 0 | Sa | Fixed | C#3 | 138.59 |
| 1 | re | Komal | D3 | 146.83 |
| 2 | Re | Shuddha | D#3 | 155.56 |
| 3 | ga | Komal | E3 | 164.81 |
| 4 | Ga | Shuddha | F3 | 174.61 |
| 5 | Ma | Shuddha | F#3 | 185.00 |
| 6 | Ma# | Tivra | G3 | 196.00 |
| 7 | Pa | Fixed | G#3 | 207.65 |
| 8 | dha | Komal | A3 | 220.00 |
| 9 | Dha | Shuddha | A#3 | 233.08 |
| 10 | ni | Komal | B3 | 246.94 |
| 11 | Ni | Shuddha | C4 | 261.63 |
| 12 | Sa↑ | Next octave | C#4 | 277.18 |

Pa is acoustically/musically a fixed swara, and is grouped with the shuddha grid lines for display. Sa has its own solid green grid. Lowercase letters identify komal swaras; `Ma#` identifies tivra Madhyam. Saptak suffixes are relative to the selected Madhya Sa, rather than Western C boundaries:

- `↓` — Mandra saptak (one octave below)
- No suffix — Madhya saptak
- `↑` — Taar saptak (one octave above)
- `↓2` / `↑2` — Ati Mandra / Ati Taar (two octaves away); larger suffix numbers cover further registers.

Changing Sa relabels the stored frequencies and resets the graph's default range around the new tonic. It does not transpose your voice or change the pitch detector. In Western mode the tonic summary is hidden.

**Musical limitation:** equal temperament is a practical harmonium-style reference. Actual Hindustani intonation may differ with raga, musical context, shruti and expressive movement. The app does not implement raga-specific target pitches or a just-intonation system.

### Target frequency and cents

For the nearest MIDI note `n`, the target frequency and error are:

$$
f_{target}=A4\,2^{(n-69)/12}
$$

$$
c=1200\log_2(f/f_{target})=100(m-n)
$$

A positive deviation is sharp; a negative deviation is flat. One semitone is 100 cents and one octave is 1200 cents. For example, singing 210 Hz when the nearest Pa target is 207.65 Hz produces approximately +19.5 cents.

The Tuner measures deviation from the **nearest** equal-tempered note, not the note you intended to sing. A green reading does not guarantee that the chosen swara is correct for the melody or raga.

## Pitch history and Tuner

| Behavior | Pitch history | Tuner |
| --- | --- | --- |
| Pitch source | Octave-corrected frequency, or raw YIN when disabled | Same corrected/raw input |
| Extra smoothing | None | Median of up to three readings; for two readings, their mean |
| Display | Continuous fractional MIDI position | Nearest note, target frequency and cents |
| Large pitch change | Normal movements retained; octave tracker handles near-octave jumps | Clear smoothing when consecutive accepted readings differ by more than 70 cents |
| Silence / uncertain pitch | Gap | Clear numerical readouts and smoothing |
| Confirmed octave run | Provisional points restored to original raw values | Current accepted reading used; prior numerical readings are not replayed |

The history stores `{time, frequency}` points; a `null` frequency breaks the line. Time is derived from the animation-frame clock, not a saved audio recording. The graph is redrawn as the time window moves, and freezes when the microphone stops. The history range initially spans `saMidi - 12` to `saMidi + 24`. It expands to contain detected values; it does not continuously shrink around the current note. Clearing the graph, changing Sa/tuning or changing the visible duration resets the base range and includes applicable visible history.

The graph fills the available viewport and adapts to the collapsed/expanded Tuner, update banner, window size and phone orientation. Very short screens may require vertical scrolling. Changing notation, Sa or A4 tuning reinterprets existing frequency samples; clearing the graph or reloading the page removes them.

## Alternative pitch detection algorithms

YIN is a good fit for this dependency-free, monophonic, real-time browser application. Other approaches are worth considering if accuracy, background-music resistance, computational efficiency or multi-pitch tracking becomes more important. These comparisons describe algorithmic trade-offs; they are not benchmarks of alternative implementations in this app.

| Approach | Main idea | Pros | Cons |
| --- | --- | --- | --- |
| FFT peak detection | Transform a window to the frequency domain and select the strongest peak. | Efficient FFT; easy to visualize spectrum; simple for pure tones. | Strong harmonics can be mistaken for F0; spectral bin spacing, leakage and window length affect accuracy; largest peak alone is not robust for singing. |
| Harmonic Product Spectrum / harmonic summation | Combine spectral energy at integer multiples of candidate fundamentals. | Uses multiple harmonics; can recover a weak fundamental; FFT-based. | Sensitive to noise, missing harmonics, subharmonics, mixtures and the selected harmonic count. Requires a suitable window and peak refinement. |
| Autocorrelation | Correlate the waveform with shifted copies and find a repeating lag. | Simple period-based estimation; works on harmonically rich periodic sounds. | Ambiguous peaks and octave errors; needs normalization and a peak-selection policy. |
| McLeod Pitch Method (MPM) | Normalized square difference function and peak selection. | Practical alternative for monophonic musical pitch; can provide a periodicity-quality measure. | Still affected by harmonic ambiguities, nonstationary sound and multiple sources; requires threshold tuning. |
| YIN (current core) | Squared difference, cumulative normalization, first acceptable trough, interpolation. | Lightweight, interpretable, no model weights or network; effective for many vocal sounds. | Single-frame ambiguity, occasional octave errors, imperfect voicing decisions and difficulty separating instruments from voice. |
| YIN + targeted octave tracker (current app) | Retain plausible minima and use short continuity checks. | Low additional computational cost; keeps ordinary pitch variations; configurable correction strength. | Heuristic thresholds; can suppress brief real jumps or accept persistent errors; backdating changes recent graph points. |
| pYIN | Probabilistic YIN candidate generation and temporal decoding. | Multiple F0 hypotheses with structured temporal tracking; can improve voiced/unvoiced decisions and reduce short-term errors. | Greater implementation complexity and possible decoding latency; needs a suitable real-time or fixed-lag design for this PWA. |
| CREPE / neural pitch estimator | A trained neural network predicts pitch from audio frames. | Learned representations can be robust to some noise and timbre variation; potentially strong monophonic F0 accuracy. | Model download/cache size, runtime dependencies, mobile CPU/GPU/battery costs, domain mismatch and latency; not automatically a vocal separator. |
| Vocal source separation + pitch detector | First estimate an isolated vocal signal, then track its pitch. | More appropriate when karaoke or instruments dominate the microphone signal. | Considerably more computationally demanding; separation artifacts can impair tracking; may require a model and introduce latency. |
| Multi-pitch / predominant-melody estimation | Estimate several simultaneous fundamentals, or select the main melody in a mixture. | Better aligned with polyphonic music than single-F0 detection. | Requires choosing which pitch represents the singer; complexity and latency; a different UI/algorithmic problem from a simple tuner. |

### FFT versus YIN in more detail

An FFT spectrum describes the frequencies present in a window. At 24 kHz, a 2160-sample analysis window has a basic DFT bin spacing of `24000 / 2160 ≈ 11.1 Hz`. Zero-padding can sample the spectrum more finely and spectral interpolation can improve peak estimates, but neither creates additional time-domain information. A pure largest-bin detector would be a poor choice for precise vocal intonation; sophisticated spectral/harmonic estimators can nevertheless achieve much finer F0 estimates than the raw bin spacing.

A voice at 138.59 Hz may have a stronger harmonic at 277.18 Hz. Selecting only the largest FFT peak could report the upper octave. YIN instead looks for periodic repetition of the combined waveform. It often identifies the underlying period even with a weak fundamental, although sufficiently strong harmonic ambiguity can still cause mistakes.

The algorithms are not mutually exclusive. An optimized YIN implementation can use FFT-based correlation to accelerate the difference calculation while retaining YIN's normalization and candidate-selection logic. The current app uses the direct time-domain loop rather than that optimization.

### pYIN versus the current tracker

pYIN ([2](#technical-references)) uses a probability distribution on YIN thresholds to generate pitch candidates, then a temporal model to decode the pitch trajectory. It is a logical next step if the heuristic tracker proves insufficient. For live singing, a streaming or fixed-lag decoder would be needed rather than relying on the complete future recording. Its state-transition assumptions would also need tuning for Hindustani ornamentation.

### Machine learning options

CREPE ([3](#technical-references)) is a convolutional neural-network-based monophonic pitch estimator operating on audio waveforms. A browser-compatible model could potentially replace or supplement YIN. An on-device inference runtime such as TensorFlow.js or ONNX Runtime Web could keep the audio local, but this would add model assets, offline caching requirements and a new performance/compatibility testing burden. The model's accuracy and latency on actual voices, mobile hardware and music mixtures must be measured; stronger published results do not guarantee better behavior in every singing scenario.

For this app, the recommended development order is:

1. Tune the existing YIN and targeted octave tracker against real singing samples.
2. Add diagnostics or improve candidate tracking if specific failure patterns remain.
3. Compare MPM, optimized YIN or pYIN using identical test material and latency constraints.
4. Evaluate neural pitch estimation or vocal separation only if the remaining use case justifies their extra complexity.

## Suggested tuning profiles

These are experimental starting points, **not validated presets**. Change one parameter at a time, compare the same phrase, and inspect both the graph and Tuner. The actual acceptable range depends on the singer and selected Sa.

| Parameter | Build 8 default | Sustained swara practice | Faster meend / taan |
| --- | ---: | ---: | ---: |
| `MIN_FREQ` | 55 Hz | 65 Hz (if suitable) | 55 Hz |
| `MAX_FREQ` | 1500 Hz | 800 Hz (if suitable) | 1000 Hz (if suitable) |
| `ANALYSIS_MS` | 50 ms | 50 ms | 25 ms |
| `ANALYSIS_SECONDS` | 0.09 s | 0.10 s | 0.07 s |
| `YIN_THRESHOLD` | 0.17 | 0.15 | 0.17 |
| Octave correction | Medium | Strong or Medium | Light or Off |
| Mic sensitivity | 50 | Adjust to room/voice | Adjust to room/voice |
| Graph height/spacing | Automatic | Automatic | Automatic |

These settings illustrate trade-offs. A shorter analysis interval does not remove the latency or averaging effects of the analysis window. Reducing the YIN threshold may cause more unvoiced frames or even more subharmonic errors when the first true minimum is rejected. Strong octave correction improves suppression of short octave jumps but cannot fix every error.

For mobile performance, first try increasing `ANALYSIS_MS` to 60–75 ms if necessary; this reduces analysis workload but also reduces temporal detail. Avoid narrowing the frequency range below the notes you actually need. Prefer automatic graph dimensions, and consider lowering canvas pixel density if graphical performance is the limiting factor.

### Suggested diagnostic tests

For changes to the algorithm, use a mix of synthetic and real recordings/inputs:

- Stable sine waves and harmonic-rich tones across the full intended F0 range.
- A known tone with strong second harmonic, and abrupt changes in harmonic balance.
- Silence, white noise, quiet singing and microphone-level changes.
- Isolated half/double-frequency errors versus sustained genuine octave transitions.
- New phrases beginning in a different octave after silence.
- Vibrato, slow meend, fast taan and ordinary semitone transitions.
- Voice with and without tanpura or karaoke accompaniment.
- Actual desktop, Android and iOS performance at their native audio sample rates.

Useful measurements include absolute cents error, octave-error rate, missed/false voiced detections, response latency, and processing time per frame. Validate against known reference frequencies or annotated vocal F0 where available, rather than judging only the visual smoothness of the graph.

## Version management and PWA updates

### One source of truth

Every release is identified by a string in `service-worker.js`:

```javascript
const APP_VERSION = '8';
```

For the next release, change it to `'9'`. Do not add a redundant build constant to the HTML. The service worker derives its scoped cache name from the version, and the app retrieves the version through `GET_VERSION` messages sent to the relevant worker. The worker that originally controlled the page identifies the installed/running build; an available waiting worker identifies the downloaded update.

`CACHE_PREFIX`, `CACHE_NAME`, `SCOPE`, `INDEX_URL`, `APP_URLS` and `ENTRY_PATHS` are derived or structural service-worker values. Normally, only `APP_VERSION` changes between releases. When adding new runtime assets, update the manifest and cache asset list as needed.

### Lifecycle

1. The browser checks for changes to `service-worker.js`. The app also explicitly requests checks on launch, return to the foreground, reconnecting to the network, periodic visible-page intervals, and manual **Check for updates**.
2. A new worker downloads the app shell into its own versioned cache. Cache installation must succeed before the worker becomes ready to activate.
3. A ready worker normally waits while existing app pages are open. The application displays a main-screen update banner and a green indicator on the About button. While microphone capture is active or starting, only the indicator is shown and update actions are disabled.
4. **Later** dismisses the banner for that candidate but leaves the About indicator. The About dialog displays version information and permits another update check.
5. **Update now** asks the user to confirm that reloading will clear pitch history. The page sends `SKIP_WAITING` to activate the waiting worker, then reloads after the controller changes. When another window has already activated the new worker, the current page offers a reload instead. Only an explicitly approved update forces a reload in the current window.
6. On activation, the new worker removes older caches belonging to the same application scope and claims existing clients. Natural activation can also happen when the old pages close.

Cache-first app-shell serving keeps the controlled page and service-worker version consistent in normal operation. If a required cached resource is evicted, the worker falls back to the network rather than inserting potentially newer assets into an older cache. That exceptional fallback means version consistency is not an absolute guarantee.

### Release checklist

- Make changes to `index.html` (and other required assets, if any).
- Increment **only** `APP_VERSION` in `service-worker.js`.
- Commit and deploy changed runtime files together to GitHub Pages.
- Update this README if defaults, behavior or algorithm details changed. Its reference to Build 8 describes the documented source snapshot; it is not a runtime version constant.
- Test a fresh load, microphone permissions, graph/notation behavior, update from an existing installation and offline relaunch.
- Verify the About build number and check that the manifest, icons, service worker and app URL are available over HTTPS.

An existing installation from before version messaging was introduced may need to close and reopen before it can show the current update controls. A directly opened HTML file without a service worker reports Standalone mode rather than a numbered build. A legacy worker that cannot answer version messages may report its version as unavailable.

For stale-cache problems, inspect **Chrome DevTools → Application → Service Workers / Cache Storage / Manifest**. If necessary, close all app instances or clear site data and reopen; clearing site data can also remove saved user preferences and permissions.

## Limitations and troubleshooting

| Symptom | Possible reason | What to try |
| --- | --- | --- |
| Frequent jumps by one octave | Harmonic ambiguity, noise, register changes | Start with Medium correction; try Strong, adjust the vocal range, or compare with correction Off. |
| Genuine short octave notes missing | Confirmation too long | Select Light or disable correction. |
| Gaps while singing quietly | Silence gate too strict or YIN mismatch too high | Increase microphone sensitivity gradually; compare threshold values; keep background noise low. |
| Gaps during fast pitch changes | Insufficient periodicity within the window | Experiment with a slightly shorter analysis window; maintain enough cycles for low notes. |
| Pitch history changes briefly after a jump | Pending octave run subsequently confirmed | Expected backdating behavior; recent provisional points are revised. |
| Notes sound right but Tuner shows sharp/flat | Equal-tempered reference differs from intended intonation; Sa or A4 mismatch | Check tonic and reference tuning; account for raga-specific intonation. |
| Tanpura or karaoke appears in the graph | Monophonic detection of mixed microphone audio | Use headphones for accompaniment and a close microphone; the app does not isolate vocals. |
| Missing labels or compressed graph | Limited viewport or manual spacing | Scroll vertically or adjust graph spacing/height; expand Tuner only when needed. |
| App slows or heats up on phone | Frequent analysis or high-density canvas drawing | Increase analysis interval; consider canvas density and graph duration. |
| Microphone unavailable | Insecure URL, permission denial or device interruption | Use HTTPS/localhost, check browser/OS permissions, and restart microphone capture. |
| History lost after reload | History is in-memory only | Expected; saved Sa and octave-correction preferences survive, but recorded pitch points do not. |
| Update or install fails | Stale cache, missing assets, unsupported context or network | Check the manifest and service-worker status, verify all assets, and follow the release checklist. |

Browser audio scheduling, device microphone processing and OS interruptions can affect results. Capture is intended for an active foreground page; backgrounding, phone calls or screen locking may interrupt it. No particular level of accuracy is guaranteed for all singers, devices or acoustic environments. The source inspection used for this README is not a fresh physical-device validation or benchmark.

## Technical references

1. Alain de Cheveigné and Hideki Kawahara (2002). *YIN, a fundamental frequency estimator for speech and music*. Journal of the Acoustical Society of America, 111(4), 1917–1930. [DOI: 10.1121/1.1458024](https://doi.org/10.1121/1.1458024) · [PubMed](https://pubmed.ncbi.nlm.nih.gov/12002874/).
2. Matthias Mauch and Simon Dixon (2014). *pYIN: A fundamental frequency estimator using probabilistic threshold distributions*. IEEE ICASSP, 659–663. [DOI: 10.1109/ICASSP.2014.6853678](https://doi.org/10.1109/ICASSP.2014.6853678).
3. Jong Wook Kim, Justin Salamon, Peter Li and Juan Pablo Bello (2018). *CREPE: A Convolutional Representation for Pitch Estimation*. IEEE ICASSP, 161–165. [Paper](https://arxiv.org/abs/1802.06182).
4. [MDN: AnalyserNode](https://developer.mozilla.org/en-US/docs/Web/API/AnalyserNode), [getUserMedia](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia), and [Service Worker API](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API).

---

© 2026 Shrikant Joshi.
