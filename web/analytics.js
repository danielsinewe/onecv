import { mountDatafastGuide, prepareDatafastReplayPageview, registerDatafastReplayControl, startDatafastReplay, stopDatafastReplay, subscribeDatafastReplay, datafastReplayState, datafastReplayCanStart } from "./datafast-replay.js";
import { captureDataFastGoal, dataFastConsentEvent, getDataFastChoice, hasDataFastConsent, mountDataFast, setDataFastChoice, subscribeDatafastReplayPageviews } from "./datafast-client.js";
import { createLaunchTracker } from "./launch-events.js";
import { createPublicAhrefs } from "./public-ahrefs.js";

const ahrefs = createPublicAhrefs(window);

const measurementId = "G-JCEGJ83QQN";
const consentStorageKey = "onecv_google_analytics_consent";
const validChoices = new Set(["granted", "denied"]);
let currentConsent = null;
function safeGtag(...args) { try { window.gtag?.(...args); } catch { /* Independent analytics choices stay usable. */ } }

const googleLaunch = createLaunchTracker({
  getConsent: () => currentConsent,
  emit: (name, parameters) => { try { window.gtag?.("event", name, parameters); } catch {} },
  location: window.location, navigator: window.navigator,
});
const dataFastLaunch = createLaunchTracker({
  getConsent: () => hasDataFastConsent() ? "granted" : "denied",
  emit: (name) => captureDataFastGoal(name),
  location: window.location, navigator: window.navigator,
});
export const trackLaunchEvent = (name) => {
  const google = googleLaunch(name);
  const datafast = dataFastLaunch(name);
  return google || datafast;
};

window.dataLayer = window.dataLayer || [];
window.gtag = window.gtag || function gtag() {
  window.dataLayer.push(arguments);
};

safeGtag("consent", "default", {
  analytics_storage: "denied",
  ad_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
  wait_for_update: 500,
});

function storedConsent() {
  try {
    const value = window.localStorage.getItem(consentStorageKey);
    return validChoices.has(value) ? value : null;
  } catch {
    return null;
  }
}

function updateConsent(choice) {
  currentConsent = choice;
  safeGtag("consent", "update", {
    analytics_storage: choice,
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
  });

  try {
    window.localStorage.setItem(consentStorageKey, choice);
  } catch {
    // Consent still applies for this page when storage is unavailable.
  }
}

const initialConsent = storedConsent();
const initialAhrefsConsent = ahrefs.choice();
if (initialConsent) updateConsent(initialConsent);

const tag = document.createElement("script");
tag.async = true;
tag.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
document.head.append(tag);

safeGtag("js", new Date());
safeGtag("config", measurementId);

function addConsentControls() {
  ahrefs.sync();
  let nativeChoiceOnly = Boolean(initialConsent) && !initialAhrefsConsent;
  let manuallyOpen = false;
  const replayScope = document.querySelector("#how-it-works");
  if (replayScope) mountDatafastGuide(replayScope);
  subscribeDatafastReplayPageviews(prepareDatafastReplayPageview);
  mountDataFast(window.location.pathname);
  document.querySelector(".setup-preview video")?.addEventListener("ended", () => {
    trackLaunchEvent("onecv_setup_preview_completed");
  });
  const settingsHost = document.querySelector("header.shell.nav");
  if (settingsHost && !settingsHost.querySelector("[data-analytics-settings]")) {
    const settingsButton = document.createElement("button");
    settingsButton.className = "nav-link footer-consent-button";
    settingsButton.type = "button";
    settingsButton.dataset.analyticsSettings = "";
    settingsButton.textContent = "Cookie settings";
    settingsHost.append(settingsButton);
  }

  const banner = document.createElement("section");
  banner.className = "analytics-consent";
  banner.dataset.analyticsConsent = "";
  banner.setAttribute("aria-label", "Analytics consent");
  banner.setAttribute("aria-modal", "true");
  banner.setAttribute("role", "dialog");
  banner.innerHTML = `
    <div>
      <strong>Optional analytics</strong>
      <p>${nativeChoiceOnly ? "Allow optional Ahrefs public-page analytics? Your Google Analytics choice is kept. CV fields and setup commands are not shared with Ahrefs." : "Allow optional Google Analytics and Ahrefs to help improve 1CV? Ahrefs receives public page paths, never CV fields or setup commands. Advertising stays off."}</p>
      <a href="/cookie-policy/">Cookie policy</a>
    </div>
    <div class="analytics-consent-actions" data-existing-analytics>
      <button type="button" data-consent-choice="denied">Reject all optional</button>
      <button class="analytics-consent-allow" type="button" data-consent-choice="granted">Allow Google + Ahrefs</button>
    </div>`;
  const dataFastControls = document.createElement("fieldset");
  dataFastControls.dataset.datafastPreferences = "";
  dataFastControls.innerHTML = `<legend>Optional DataFast analytics</legend>
    <p>Allow DataFast public visits and setup milestones? First-party analytics IDs last up to 30 days. CV entries, setup commands and private route details are excluded. Withdraw in Cookie settings. <a href="https://datafa.st/privacy-policy">DataFast privacy</a></p>
    <div class="analytics-consent-actions"><button type="button" data-datafast-choice="denied">Decline DataFast</button><button type="button" data-datafast-choice="granted">Allow DataFast</button></div>`;
  const replayControls = document.createElement("div");
  replayControls.innerHTML = `<p>Optional masked replay of the static “From profile to prepared” section only. Start separately for this visit. All text is masked; controls and reviewed attributes may be recorded for 7 days. Profile/setup interaction, hiding or leaving stops collection. Already-sent safe chunks can finish or retry. <a href="/cookie-policy/">Details</a></p><div class="analytics-consent-actions"><button type="button" data-replay-start>Start masked replay</button><button type="button" data-replay-stop>Stop replay</button></div><p data-replay-status role="status"></p>`;
  dataFastControls.append(replayControls);
  banner.append(dataFastControls);
  document.body.append(banner);
  const refresh = () => {
    const dataFastChoice = getDataFastChoice();
    const dataFastOnly = Boolean(currentConsent) && Boolean(ahrefs.choice()) && !dataFastChoice && !manuallyOpen;
    banner.querySelector("[data-existing-analytics]").hidden = dataFastOnly;
    banner.querySelector("p").textContent = dataFastOnly
      ? "Your Google Analytics and Ahrefs preferences stay as saved. Choose optional DataFast visits and milestones separately."
      : nativeChoiceOnly ? "Allow optional Ahrefs public-page analytics? Your Google Analytics choice is kept. CV fields and setup commands are not shared with Ahrefs."
      : "Allow optional Google Analytics and Ahrefs? Advertising stays off. Choose DataFast separately below.";
    for (const button of dataFastControls.querySelectorAll("[data-datafast-choice]")) {
      button.setAttribute("aria-pressed", String(dataFastChoice?.allowed === (button.dataset.datafastChoice === "granted")));
    }
    banner.querySelector('[data-consent-choice="denied"]').textContent = nativeChoiceOnly ? "Decline Ahrefs" : "Reject all optional";
    banner.querySelector('[data-consent-choice="granted"]').textContent = nativeChoiceOnly ? "Allow Ahrefs" : "Allow Google + Ahrefs";
    if (!manuallyOpen) banner.hidden = Boolean(currentConsent && ahrefs.choice() && dataFastChoice);
  };
  dataFastControls.querySelectorAll("[data-datafast-choice]").forEach((button) => {
    button.addEventListener("click", () => { manuallyOpen = false; setDataFastChoice(button.dataset.datafastChoice === "granted"); refresh(); });
  });
  const refreshReplay = () => {
    const state = datafastReplayState();
    replayControls.querySelector('[data-replay-start]').disabled = !datafastReplayCanStart() || state === 'active' || state === 'waiting';
    replayControls.querySelector('[data-replay-stop]').disabled = state !== 'active' && state !== 'waiting';
    replayControls.querySelector('[data-replay-status]').textContent = state === 'active' ? 'Masked replay active for the static section.' : state === 'waiting' ? 'Waiting for recording permission from DataFast.' : datafastReplayCanStart() ? 'Replay is off. Start is optional.' : 'Replay is off or unavailable. It requires a clean eligible pageview, DataFast consent, and no profile/setup interaction.';
  };
  replayControls.querySelector('[data-replay-start]').addEventListener('click', event => { startDatafastReplay(event.isTrusted); refreshReplay(); });
  replayControls.querySelector('[data-replay-stop]').addEventListener('click', () => stopDatafastReplay(false));
  document.querySelectorAll('[data-analytics-settings], [data-consent-choice], [data-datafast-choice], [data-replay-start], [data-replay-stop]').forEach(registerDatafastReplayControl);
  subscribeDatafastReplay(refreshReplay);
  refreshReplay();
  window.addEventListener(dataFastConsentEvent, refresh);

  const openBanner = () => {
    nativeChoiceOnly = false;
    manuallyOpen = true;
    refresh();
    banner.querySelector("p").textContent = "Allow optional Google Analytics and Ahrefs to help improve 1CV? Ahrefs receives public page paths, never CV fields or setup commands. Advertising stays off.";
    banner.hidden = false;
  };
  const closeBanner = () => { manuallyOpen = false; refresh(); };

  document.querySelectorAll("[data-analytics-settings]").forEach((button) => {
    button.addEventListener("click", openBanner);
  });

  banner.querySelectorAll("[data-consent-choice]").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.dataset.consentChoice === "denied" && !nativeChoiceOnly) setDataFastChoice(false);
      if (!nativeChoiceOnly) updateConsent(button.dataset.consentChoice);
      ahrefs.setChoice(button.dataset.consentChoice);
      nativeChoiceOnly = false;
      closeBanner();
    });
  });

  refresh();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", addConsentControls, { once: true });
} else {
  addConsentControls();
}
