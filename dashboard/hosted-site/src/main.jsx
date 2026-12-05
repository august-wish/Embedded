import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import parse, { attributesToProps, domToReact } from 'html-react-parser';
import template from './dashboard-template.html';
import { advanceCaneWindow, emptyCaneWindow, predictCaneMotion, SENSOR_AI_MODEL, SENSOR_AI_WINDOW } from './sensor-ai.js';
import { applyFirebaseStreamEvent, readFallFlag } from './firebase-fall-stream.js';

const markup = template.match(/<body>([\s\S]*?)<script\s+src=/)?.[1];
if (!markup) throw new Error('Dashboard template body is missing');

const initialPerson = { display_name: 'Somchai', device_id: 'SC-ESP32-001', relationship: 'Family member' };
const FIREBASE_LATEST_URL = 'https://smart-cane-48bb0-default-rtdb.asia-southeast1.firebasedatabase.app/smart_cane/latest.json';
const FALL_NOTICE_MS = 120000;
const demoBase = {
  status: 'Safe', state: 'safe', safetyMessage: 'No safety concerns detected. Smart Cane is monitoring normally.',
  connection: 'Demo', sync: 'Example data only', movement: 'Walking', movementChip: 'Normal',
  movementDetail: 'Steady movement pattern', heart: 76, light: 620, obstacle: 146,
  heartValid: true, lightValid: true, gpsValid: true, latitude: 13.7262, longitude: 100.5581,
  gpsAccuracy: 6, freshness: 'sample', schemaVersion: '0.2.1', sourceId: 'NODE_DEMO_01',
  gatewayId: 'GW_DEMO_01', originKind: 'simulated', sourceSeq: 125, nodeFreshness: 'sample', emergency: false, warningType: null,
  alertType: '', eventTime: 'Unavailable', recentEvents: [], ai: null, aiDetail: null,
  aiValid: false, aiConfidence: null, aiModelName: null, aiModelVersion: null,
};
const scenarios = {
  normal: {},
  high_heart: { status: 'Warning', state: 'warning', safetyMessage: 'Heart rate is higher than the expected resting range. Please check how the user is feeling.', heart: 132, light: 540, movement: 'Stationary', movementChip: 'Resting', movementDetail: 'Minimal movement detected', warningType: 'heart' },
  dark: { status: 'Caution', state: 'warning', safetyMessage: 'The user appears to be in a dark environment. Visibility may be limited.', heart: 75, light: 8, movementDetail: 'Steady movement in low light', warningType: 'dark' },
  obstacle: { status: 'Warning', state: 'warning', safetyMessage: 'A nearby obstacle was detected. The user is still moving normally.', obstacle: 34, heart: 78 },
  fall: { status: 'Emergency', state: 'emergency', safetyMessage: 'A simulated cane drop requires a caregiver check. This does not prove the person fell.', movement: 'Possible cane drop', movementChip: 'Check user', movementDetail: 'Simulated cane tilt change', heart: 91, emergency: true, alertType: 'Possible cane drop' },
  sos: { status: 'Emergency', state: 'emergency', safetyMessage: 'The SOS button was pressed. Contact the user and verify their location.', movement: 'Stationary', movementChip: 'Check user', movementDetail: 'No movement for 18 sec', heart: 88, emergency: true, alertType: 'SOS button pressed' },
  offline: { status: 'Offline', state: 'offline', safetyMessage: 'Live monitoring is unavailable. Displaying the last known readings from 4 minutes ago.', connection: 'Offline', sync: 'Last seen 4 min ago', movement: 'Unknown', movementChip: 'Offline', movementDetail: 'Live motion unavailable', heart: 74, gpsValid: false, freshness: 'offline', lastUpdatedLabel: '4 min ago' },
};
const emptyLive = { ...demoBase, status: 'Waiting for data', state: 'offline', safetyMessage: 'No caregiver sensor readings have arrived for this person. The shared Node feed below is separate.', connection: 'No caregiver data', sync: 'No caregiver readings yet', heart: null, light: null, obstacle: null, sourceSeq: null, nodeFreshness: 'unknown_clock', movement: '—', movementChip: 'No data', movementDetail: 'No movement reading yet', heartValid: false, lightValid: false, gpsValid: false, latitude: null, longitude: null, freshness: 'unknown_clock', originKind: 'unknown', lastUpdatedLabel: 'No caregiver reading yet', sourceId: null, gatewayId: null, sampleTime: null, cloudTime: null, nodeCloudTime: null, recentEvents: [], hasTelemetry: false, ai: null, aiValid: false, aiConfidence: null, aiModelName: null, aiModelVersion: null, aiSourceId: null, aiCloudTime: null, aiFreshness: 'unknown_clock', aiRecordPresent: false };
const scenarioLabels = { live: 'Live database', normal: 'Normal operation', high_heart: 'High heart rate', dark: 'Dark environment', obstacle: 'Obstacle detected', fall: 'Possible cane drop', sos: 'SOS triggered', offline: 'Device offline' };
const aiResultLabels = { routine_motion: 'Routine cane motion', stationary_cane: 'Cane stationary', intentional_lean: 'Cane leaned and returned', possible_cane_drop: 'Possible cane drop pattern' };

function Icon({ name }) { return <svg><use href={`#i-${name}`} /></svg>; }
function formatTime(value) {
  if (!value) return 'Unavailable';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Unavailable' : date.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
function eventLabel(type) {
  if (type === 'sos_pressed' || type === 'sos') return 'SOS button pressed';
  if (type === 'suspected_fall' || type === 'fall') return 'Possible fall detected';
  return String(type || 'Safety event').replaceAll('_', ' ');
}
function mapLive(payload) {
  const latest = payload.latest;
  const device = payload.device;
  if (!latest) {
    const firstAlert = payload.active_alerts?.[0];
    if (firstAlert) return { ...emptyLive, status: 'Emergency', state: 'emergency', safetyMessage: 'An emergency was reported. Contact the user and check the alert details.', emergency: true, alertType: eventLabel(firstAlert.event_type), eventTime: formatTime(firstAlert.occurred_at_utc), alertId: firstAlert.id, recentEvents: payload.recent_events || [] };
    return { ...emptyLive, schemaVersion: payload.contract?.schema_version || '0.2.1', recentEvents: payload.recent_events || [] };
  }
  const alert = payload.active_alerts?.[0];
  const readings = latest?.readings || {};
  const aiRecord = payload.ai_latest || (readings.ai?.valid || readings.ai?.classification || readings.ai?.model_name ? latest : null);
  const aiReading = aiRecord?.readings?.ai;
  const aiValid = Boolean(aiReading?.valid && typeof aiReading.classification === 'string' && aiReading.classification.trim());
  const node = payload.node_latest || (latest.source_id !== latest.gateway_id ? latest : null);
  const nodeDistance = node?.readings?.hc_sr04;
  const heart = readings.max30102?.bpm ?? device?.heart_rate ?? null;
  const light = readings.ldr?.lux ?? device?.light_lux ?? null;
  const heartValid = readings.max30102 ? Boolean(readings.max30102.valid) : Boolean(device?.heart_rate_valid);
  const lightValid = readings.ldr ? Boolean(readings.ldr.valid) : Boolean(device?.light_valid);
  const offline = payload.connection !== 'online' || payload.freshness === 'unknown_clock';
  const stale = payload.freshness === 'stale';
  const highHeart = heartValid && Number(heart) >= 120;
  const lowLight = lightValid && Number(light) < 30;
  const gps = readings.gps;
  const gpsValid = Boolean(gps?.fix_valid) && Number.isFinite(Number(gps?.fix_age_ms)) && Number(gps.fix_age_ms) <= (payload.contract?.gps_current_after_ms ?? 90000) && payload.freshness === 'fresh';
  const seconds = payload.stale_seconds;
  const lastUpdatedLabel = seconds == null ? 'Unavailable' : seconds < 10 ? 'Just now' : `${seconds} sec ago`;
  return {
    ...demoBase, hasTelemetry: true, status: alert ? 'Emergency' : offline ? 'Offline' : stale ? 'Stale data' : highHeart ? 'Warning' : lowLight ? 'Caution' : 'Safe',
    state: alert ? 'emergency' : offline ? 'offline' : (stale || highHeart || lowLight) ? 'warning' : 'safe',
    safetyMessage: alert ? (eventLabel(alert.event_type) === 'SOS button pressed' ? 'The SOS button was pressed. Contact the user and verify their location.' : 'Possible fall detected. Immediate caregiver attention is recommended.') : offline ? `No telemetry received for ${seconds ?? 'an unknown number of'} seconds. Showing the last known reading.` : stale ? 'The latest record is stale and is not being presented as current data.' : highHeart ? 'Heart rate is higher than the expected resting range. Please check how the user is feeling.' : lowLight ? 'The user appears to be in a dark environment. Visibility may be limited.' : 'Live device data is connected. No safety concerns detected.',
    connection: offline ? 'Offline' : 'Live', sync: offline || stale ? `Last seen ${lastUpdatedLabel}` : 'Database synced',
    movement: readings.mpu6050?.valid ? readings.mpu6050.classification || 'Unknown' : device?.movement || 'Unknown',
    movementChip: alert ? 'Emergency' : offline ? 'Stale' : 'Live', movementDetail: offline ? 'Last known movement' : 'Live MPU6050 classification',
    heart, light, heartValid, lightValid, warningType: highHeart ? 'heart' : lowLight ? 'dark' : null,
    emergency: Boolean(alert), alertType: alert ? eventLabel(alert.event_type) : '', eventTime: formatTime(alert?.occurred_at_utc), alertId: alert?.id,
    acknowledged: Boolean(alert?.acknowledged), gpsValid, latitude: gpsValid ? gps.lat_deg : null, longitude: gpsValid ? gps.lon_deg : null, gpsAccuracy: gps?.accuracy_m,
    schemaVersion: latest?.schema_version || payload.contract?.schema_version || '0.2.1', sourceId: node?.source_id || latest?.source_id || device?.source_id,
    gatewayId: latest?.gateway_id || device?.gateway_id, originKind: latest?.origin_kind || device?.origin_kind || 'unknown',
    freshness: payload.freshness, sampleTime: latest?.times?.source_sample_at_utc, cloudTime: latest?.times?.cloud_ingested_at_utc,
    sourceSeq: node?.source_seq ?? null, distanceCm: nodeDistance?.valid && Number.isFinite(Number(nodeDistance.distance_cm)) ? Number(nodeDistance.distance_cm) : null,
    nodeCloudTime: node?.times?.cloud_ingested_at_utc || null, nodeFreshness: payload.node_freshness || 'unknown_clock',
    lastUpdatedLabel, recentEvents: payload.recent_events || [], ai: aiValid ? aiReading.classification : null,
    aiValid, aiRecordPresent: Boolean(aiRecord),
    aiConfidence: aiValid && Number.isFinite(Number(aiReading.confidence)) && aiReading.confidence != null && Number(aiReading.confidence) >= 0 && Number(aiReading.confidence) <= 1 ? Number(aiReading.confidence) : null,
    aiModelName: aiReading?.model_name || null, aiModelVersion: aiReading?.model_version || null,
    aiSourceId: aiRecord?.source_id || null, aiCloudTime: aiRecord?.times?.cloud_ingested_at_utc || null,
    aiFreshness: payload.ai_latest ? payload.ai_freshness : aiRecord ? payload.freshness : 'unknown_clock',
  };
}
function withFirebaseNode(data, node) {
  if (!node || !Number.isSafeInteger(node.node_id) || !Number.isSafeInteger(node.seq)) return data;
  const mockOnly = !data.hasTelemetry && !data.emergency;
  const flag = node.fall_alert === true ? 'fall' : node.obstacle === true ? 'obstacle' : node.is_dark === true ? 'dark' : node.heart_valid && node.bpm >= 120 ? 'heart' : null;
  return { ...data, nodeFeed: 'firebase', nodeSourceId: String(node.node_id), sourceSeq: node.seq,
    distanceCm: node.distance_valid ? node.distance_cm : null, nodeDistanceState: node.distance_state,
    nodeFreshness: 'unknown_clock', nodeCloudTime: node.fetched_at_utc,
    nodeFallAlert: node.fall_alert, nodeObstacle: node.obstacle, nodeDark: node.is_dark,
    nodePulseOk: node.pulse_ok, nodeTiltDeg: node.tilt_deg,
    heart: node.heart_valid ? node.bpm : null, heartValid: node.heart_valid,
    light: node.light_valid ? node.light_pct : null, lightValid: node.light_valid, lightUnit: '%',
    movement: node.tilt_deg == null ? '—' : `${node.tilt_deg}°`, movementChip: node.tilt_deg == null ? 'No data' : 'From Node',
    movementDetail: node.tilt_deg == null ? 'No tilt reading yet' : 'Cane tilt angle; activity classification unavailable',
    ...(mockOnly ? {
      status: flag === 'fall' ? 'Fall flag reported' : flag ? 'Check Node reading' : 'Node readings available',
      state: flag === 'fall' ? 'emergency' : flag ? 'warning' : 'node',
      safetyMessage: flag === 'fall' ? 'Firebase reports a fall flag for Somchai. The sensor time is unknown; please check on them.'
        : flag ? 'Firebase reports a condition to check for Somchai. The sensor time is unknown.'
          : 'Showing Somchai’s mock Node feed. The sensor time is unknown.',
      connection: 'Firebase mock', sync: 'Feed fetched', lastUpdatedLabel: 'Sensor time unknown',
    } : {}),
  };
}
function ActivityList({ scenario, data }) {
  const first = scenario === 'high_heart' ? ['heart', 'High heart rate', '132 BPM · check the user'] : scenario === 'dark' ? ['sun', 'Low light detected', '8 lux · visibility may be limited'] : scenario === 'fall' ? ['alert', 'Possible cane drop', 'Simulated cane motion · check the user'] : scenario === 'sos' ? ['alert', 'SOS button pressed', 'Manual emergency triggered'] : scenario === 'obstacle' ? ['scan', 'Obstacle detected', 'Distance reported at 34 cm'] : scenario === 'offline' ? ['wifi', 'Device connection lost', 'Last contact was 4 minutes ago'] : ['move', 'Walking detected', 'Movement pattern is normal'];
  const items = scenario === 'live'
    ? data.recentEvents?.length
      ? data.recentEvents.slice(0, 4).map((event) => [ 'alert', eventLabel(event.event_type), event.gps?.fix_valid ? 'Validated location attached' : 'Location unavailable', formatTime(event.occurred_at_utc) ])
      : [['wifi', 'No cloud activity yet', 'Waiting for Gateway events', '—']]
    : [ [...first, '10:41 AM'], ['pin', 'Location updated', 'Benjakitti Park, Bangkok', '10:40 AM'], ['scan', 'Obstacle avoided', 'Object detected at 42 cm', '10:36 AM'], ['wifi', 'Device synchronized', 'All sensor data received', '10:31 AM'] ];
  return items.map(([icon, title, detail, time], index) => <div className="activity-item" key={`${title}-${index}`}><span className={`activity-dot ${index ? ['','blue','amber','green'][index] : 'teal'}`}><Icon name={icon} /></span><div><strong>{title}</strong><p>{detail}</p><span>{time}</span></div></div>);
}
function AlertArea({ data, person, acknowledged, onDetails, onAcknowledge }) {
  if (data.nodeFeed === 'firebase' && data.nodeFallAlert === true && !data.emergency) return <div className="active-alert-card"><div className="active-alert-head"><span><Icon name="alert" /></span><div><span className="alert-label">MOCK FEED · FALL FLAG</span><h3>Fall flag observed</h3><p>A fall flag was observed for {person.display_name}. Sensor time and event ID are unavailable; please check on them.</p></div></div><div className="active-alert-details"><div><span>SOURCE</span><strong>Node {data.nodeSourceId}</strong></div><div><span>SEQ</span><strong>{data.nodeFallEventSeq ?? data.sourceSeq}</strong></div><div><span>OBSERVED AT</span><strong>{formatTime(data.nodeFallObservedAt || data.nodeCloudTime)}</strong></div></div></div>;
  if (!data.emergency) return <div className="empty-state"><span><Icon name={data.state === 'offline' ? 'wifi' : 'shield'} /></span><h3>{data.state === 'offline' ? 'Smart Cane is offline' : 'No active emergency alerts'}</h3><p>{data.state === 'offline' ? 'No recent sensor data has been received.' : 'No urgent safety events require attention.'}</p></div>;
  return <div className="active-alert-card"><div className="active-alert-head"><span><Icon name="alert" /></span><div><span className="alert-label">{data.originKind === 'simulated' ? 'DEMO EMERGENCY' : 'ACTIVE EMERGENCY'}</span><h3>{data.alertType}</h3><p>{data.alertType === 'SOS button pressed' ? 'Manual SOS was triggered by the user.' : data.originKind === 'simulated' ? 'Simulated cane motion suggests a possible drop. Check on the user.' : 'A possible fall event was reported. Check on the user.'}</p></div><button className="btn btn-danger" onClick={onDetails}>View full details</button></div><div className="active-alert-details"><div><span>SOURCE</span><strong>{data.sourceId || person.device_id}</strong></div><div><span>EVENT TIME</span><strong>{data.eventTime || 'Unavailable'}</strong></div><div><span>GPS STATUS</span><strong>{data.gpsValid ? 'Validated GPS position available' : 'GPS unavailable or invalid'}</strong></div></div><div className="active-alert-actions">{data.gpsValid && <a className="btn btn-secondary" href={`https://www.google.com/maps?q=${data.latitude},${data.longitude}`} target="_blank" rel="noreferrer">Open validated location</a>}<button className={`btn ${acknowledged ? 'btn-secondary' : 'btn-danger'}`} onClick={onAcknowledge}>{acknowledged ? 'Acknowledged · emergency active' : 'Acknowledge alert'}</button></div></div>;
}

function App() {
  const [session, setSession] = useState(null);
  const [people, setPeople] = useState([]);
  const [personId, setPersonId] = useState(initialPerson.device_id);
  const [scenario, setScenario] = useState('live');
  const [liveData, setLiveData] = useState(emptyLive);
  const [page, setPage] = useState('overview');
  const [alertModal, setAlertModal] = useState(false);
  const [peopleModal, setPeopleModal] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [formMessage, setFormMessage] = useState('');
  const [toast, setToast] = useState('');
  const [aiWindow, setAiWindow] = useState(emptyCaneWindow);
  const [fallObservation, setFallObservation] = useState(null);
  const person = people.find((item) => item.device_id === personId) || initialPerson;
  const data = useMemo(() => {
    if (scenario !== 'live') return { ...demoBase, ...scenarios[scenario], sampleTime: null, cloudTime: null };
    if (person.device_id !== initialPerson.device_id || !fallObservation || Date.now() - fallObservation.observedAt >= FALL_NOTICE_MS || liveData.emergency) return liveData;
    return { ...liveData, nodeFeed: 'firebase', nodeFallAlert: true, nodeFallEventSeq: fallObservation.seq,
      nodeFallObservedAt: new Date(fallObservation.observedAt).toISOString(),
      nodeSourceId: String(fallObservation.nodeId), state: 'emergency', status: 'Fall flag observed',
      safetyMessage: 'A fall flag was observed in the Firebase mock feed. Sensor time is unknown; please check on the user.' };
  }, [scenario, liveData, fallObservation, person.device_id]);
  const heartValid = data.heartValid && data.heart != null;
  const lightValid = data.lightValid && data.light != null;
  const highHeart = heartValid && Number(data.heart) >= 120;
  const lowLight = data.nodeFeed === 'firebase' ? data.nodeDark === true : lightValid && Number(data.light) < 30;
  const nodeObstacle = data.nodeFeed === 'firebase' && data.nodeObstacle === true;
  const nodeFall = data.nodeFeed === 'firebase' && data.nodeFallAlert === true;
  const gpsValid = Boolean(data.gpsValid);
  const mapsHref = gpsValid ? `https://www.google.com/maps?q=${data.latitude},${data.longitude}` : undefined;
  const day = new Date().toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' });
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const alertCount = data.emergency || nodeFall ? 1 : 0;
  const aiState = scenario !== 'live' ? 'demo' : !data.aiRecordPresent ? 'none' : !data.aiValid ? 'invalid' : data.aiFreshness === 'fresh' ? 'recent' : 'old';
  const liveAiReady = person.device_id === initialPerson.device_id && aiWindow.samples.length === SENSOR_AI_WINDOW && aiWindow.lastFetchMs !== null && Date.now() - aiWindow.lastFetchMs <= 15000;
  const webAiResult = useMemo(() => liveAiReady ? predictCaneMotion(aiWindow.samples) : null, [liveAiReady, aiWindow]);
  const webAiState = liveAiReady ? 'recent' : aiWindow.samples.length === SENSOR_AI_WINDOW ? 'old' : 'none';

  useEffect(() => {
    let active = true;
    Promise.all([fetch('/api/session', { cache: 'no-store' }), fetch('/api/people', { cache: 'no-store' })]).then(async ([sessionResponse, peopleResponse]) => {
      if (sessionResponse.status === 401 || peopleResponse.status === 401) { window.location.assign('/'); return; }
      if (!sessionResponse.ok || !peopleResponse.ok) throw new Error('Unable to load caregiver account');
      const [userPayload, peoplePayload] = await Promise.all([sessionResponse.json(), peopleResponse.json()]);
      if (!active) return;
      setSession(userPayload.user);
      const linked = peoplePayload.people || [];
      setPeople(linked);
      if (linked.length) setPersonId(linked[0].device_id);
    }).catch((error) => { if (active) setToast(error.message); });
    return () => { active = false; };
  }, []);
  useEffect(() => { document.title = `${person.display_name} — Smart Cane Care`; }, [person.display_name]);
  useEffect(() => { setAiWindow(emptyCaneWindow()); }, [person.device_id]);
  useEffect(() => {
    if (!fallObservation) return;
    const timer = setTimeout(() => setFallObservation((current) => current === fallObservation ? null : current),
      Math.max(0, FALL_NOTICE_MS - (Date.now() - fallObservation.observedAt)));
    return () => clearTimeout(timer);
  }, [fallObservation]);
  useEffect(() => {
    if (scenario !== 'live' || person.device_id !== initialPerson.device_id || typeof EventSource === 'undefined') return;
    const stream = new EventSource(FIREBASE_LATEST_URL);
    let snapshot = null;
    const receive = (type) => (event) => {
      snapshot = applyFirebaseStreamEvent(snapshot, type, event.data);
      const fall = readFallFlag(snapshot);
      if (fall) setFallObservation((current) => current?.nodeId === fall.nodeId && current?.seq === fall.seq
        ? current : { ...fall, observedAt: Date.now() });
    };
    stream.addEventListener('put', receive('put'));
    stream.addEventListener('patch', receive('patch'));
    return () => stream.close();
  }, [scenario, person.device_id]);
  useEffect(() => { document.body.style.overflow = alertModal || peopleModal ? 'hidden' : ''; return () => { document.body.style.overflow = ''; }; }, [alertModal, peopleModal]);
  useEffect(() => {
    if (scenario !== 'live') return;
    let active = true;
    async function refresh() {
      const [dashboardResult, firebaseResult] = await Promise.allSettled([
        fetch(`/api/dashboard?device_id=${encodeURIComponent(person.device_id)}`, { cache: 'no-store' }),
        fetch('/api/node/firebase/latest', { cache: 'no-store' }),
      ]);
      if (!active) return;
      const dashboardResponse = dashboardResult.status === 'fulfilled' ? dashboardResult.value : null;
      const firebaseResponse = firebaseResult.status === 'fulfilled' ? firebaseResult.value : null;
      if (dashboardResponse?.status === 401 || firebaseResponse?.status === 401) { window.location.assign('/'); return; }
      let value = { ...emptyLive, safetyMessage: 'The caregiver database could not be reached.', sync: 'Database unavailable' };
      if (dashboardResponse?.ok) {
        try { value = mapLive(await dashboardResponse.json()); } catch { /* Keep the database unavailable state. */ }
      }
      if (person.device_id === initialPerson.device_id && firebaseResponse?.ok) {
        try {
          const nodeReading = await firebaseResponse.json();
          value = withFirebaseNode(value, nodeReading);
          const fall = readFallFlag(nodeReading);
          if (fall) setFallObservation((current) => current?.nodeId === fall.nodeId && current?.seq === fall.seq
            ? current : { ...fall, observedAt: Date.now() });
          if (active) setAiWindow((current) => advanceCaneWindow(current, nodeReading));
        } catch { /* Keep the D1 reading or demo state. */ }
      }
      if (active) setLiveData(value);
    }
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => { active = false; clearInterval(timer); };
  }, [scenario, person.device_id]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 4200);
    return () => clearTimeout(timer);
  }, [toast]);
  function navigate(next) { setPage(next); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  async function acknowledge() {
    if (scenario === 'live' && data.alertId) {
      try {
        const response = await fetch(`/api/alerts/${data.alertId}/acknowledge`, { method: 'POST' });
        if (!response.ok) throw new Error('Unable to acknowledge alert');
      } catch { setToast('Acknowledgment failed. Please check the connection and try again.'); return; }
    }
    setAcknowledged(true); setAlertModal(false); setToast('Alert acknowledged. Emergency remains active until safety is verified.');
  }
  async function addPerson(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setFormMessage('กำลังเชื่อมต่อ...');
    try {
      const response = await fetch('/api/people', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(form).entries())) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to add person');
      const refreshed = await fetch('/api/people', { cache: 'no-store' });
      const payload = await refreshed.json();
      setPeople(payload.people || []); setPersonId(result.person.device_id); form.reset();
      setFormMessage(`เชื่อมต่อ ${result.person.display_name} แล้ว`);
    } catch (error) { setFormMessage(error.message); }
  }
  async function logout() {
    try { await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' }); }
    finally { window.location.assign('/'); }
  }
  const overrides = {
    pageTitle: page === 'alerts' ? 'Emergency alerts' : 'Safety overview', currentDateLabel: day,
    welcomeTitle: `${greeting}, ${session?.name?.split(' ')[0] || 'Caregiver'}`, activePersonName: person.display_name,
    safetyStatus: data.state === 'safe' ? scenario === 'live' ? 'No active safety alerts' : 'Demo sample' : data.status,
    safetyMessage: data.state === 'safe' && scenario === 'live' ? `${person.display_name} is safe and being monitored normally.` : data.safetyMessage,
    activeDeviceId: person.device_id, lastStatusTime: data.lastUpdatedLabel || (data.state === 'offline' ? 'Unavailable' : 'Just now'), activeEmergencies: person.display_name,
    headerConnection: data.connection, syncTime: data.sync, lastSyncTop: data.cloudTime ? formatTime(data.cloudTime) : data.nodeFeed === 'firebase' ? `Fetched ${formatTime(data.nodeCloudTime)}` : data.lastUpdatedLabel || 'Waiting for data',
    heartValue: heartValid ? data.heart : '—', heartChip: data.nodeFeed === 'firebase' ? !heartValid ? 'Invalid' : highHeart ? 'High' : 'From Node' : !data.hasTelemetry && scenario === 'live' ? 'No data' : !heartValid ? 'Invalid' : data.state === 'offline' || data.freshness === 'stale' ? 'Stale' : highHeart ? 'High' : 'Normal', heartDetail: data.nodeFeed === 'firebase' ? !heartValid ? 'Pulse signal or BPM unavailable' : highHeart ? 'High BPM reported by Node' : 'BPM reported by Node' : !data.hasTelemetry && scenario === 'live' ? 'No heart rate reading yet' : !heartValid ? 'Sensor marked this reading invalid' : highHeart ? 'Above expected resting range' : 'Within resting range',
    movementLabel: data.nodeFeed === 'firebase' ? 'Cane tilt' : 'Movement status', movementValue: data.movement, movementChip: data.movementChip, movementDetail: data.movementDetail,
    lightValue: lightValid ? data.light : '—', lightUnit: data.nodeFeed === 'firebase' ? '%' : 'lux', lightChip: data.nodeFeed === 'firebase' ? !lightValid ? 'Invalid' : lowLight ? 'Dark' : 'From Node' : !data.hasTelemetry && scenario === 'live' ? 'No data' : !lightValid ? 'Invalid' : data.state === 'offline' || data.freshness === 'stale' ? 'Stale' : lowLight ? 'Low light' : 'Normal', lightDetail: data.nodeFeed === 'firebase' ? !lightValid ? 'Light percentage unavailable' : lowLight ? 'Dark flag reported by Node' : 'Light percentage reported by Node' : !data.hasTelemetry && scenario === 'live' ? 'No light reading yet' : !lightValid ? 'Sensor marked this reading invalid' : lowLight ? 'Visibility may be limited' : 'Comfortable lighting',
    heartFreshness: scenario === 'live' ? data.nodeFeed === 'firebase' ? 'Firebase · sensor time unknown' : data.hasTelemetry ? `Latest record: ${data.lastUpdatedLabel}` : 'No reading yet' : 'Demo sample',
    movementFreshness: scenario === 'live' ? data.nodeFeed === 'firebase' ? 'Firebase · sensor time unknown' : data.hasTelemetry ? `Latest record: ${data.lastUpdatedLabel}` : 'No reading yet' : 'Demo sample',
    lightFreshness: scenario === 'live' ? data.nodeFeed === 'firebase' ? 'Firebase · sensor time unknown' : data.hasTelemetry ? `Latest record: ${data.lastUpdatedLabel}` : 'No reading yet' : 'Demo sample',
    webAiStatus: liveAiReady ? 'Experimental' : webAiState === 'old' ? 'Stale input' : `${aiWindow.samples.length}/${SENSOR_AI_WINDOW} readings`,
    webAiTitle: webAiResult ? aiResultLabels[webAiResult.label] : person.device_id !== initialPerson.device_id ? 'No Node feed for this person' : webAiState === 'old' ? 'Waiting for a new sequence' : 'Waiting for 6 distinct readings',
    webAiDetail: webAiResult ? webAiResult.label === 'possible_cane_drop' ? 'The browser model suggests checking the cane. It was trained only on simulated tilt data; this does not confirm a person fell.' : 'The browser model classified six cane tilt readings. Its synthetic training has not been validated on a physical cane.' : aiWindow.samples.length ? 'Repeated seq values are ignored. Six consecutive new readings about five seconds apart are required.' : 'Waiting for six new Node tilt readings to run the browser model.',
    webAiScore: webAiResult ? `${(webAiResult.score * 100).toFixed(1)}% · uncalibrated` : '—',
    webAiModel: SENSOR_AI_MODEL,
    webAiSource: liveAiReady ? `Node ${aiWindow.nodeId} · seq ${aiWindow.samples[0].seq}–${aiWindow.samples.at(-1).seq}` : '—',
    webAiReceived: liveAiReady ? formatTime(aiWindow.samples.at(-1).fetched_at_utc) : 'Unavailable',
    aiStatus: { demo: 'Demo only', none: 'No data', invalid: 'Invalid', recent: 'Recent result', old: 'Last known' }[aiState],
    aiTitle: data.aiValid ? data.ai : aiState === 'invalid' ? 'AI result unavailable' : 'No AI result yet',
    aiDetail: aiState === 'demo' ? data.aiDetail : aiState === 'none' ? 'Waiting for a model result from the device.' : aiState === 'invalid' ? 'The latest model result was marked invalid.' : aiState === 'old' ? 'This is the last recorded classification; no recent AI result has arrived.' : 'Latest classification reported by the device model.',
    aiSummaryConfidence: data.aiValid && data.aiConfidence != null ? `${Math.round(data.aiConfidence * 100)}%` : '—',
    aiModel: data.aiModelName ? [data.aiModelName, data.aiModelVersion].filter(Boolean).join(' ') : '—',
    aiSource: scenario === 'live' ? data.aiSourceId || '—' : 'Demo sample',
    aiReceived: scenario === 'live' ? formatTime(data.aiCloudTime) : 'Demo sample',
    contractVersion: `v${data.schemaVersion || '0.2'}`, sourceIdentity: `${data.sourceId || person.device_id} · ${data.gatewayId || person.device_id}`, originKind: data.originKind === 'physical' ? 'Physical device' : data.originKind === 'simulated' ? 'Simulated data' : 'Unknown origin', freshnessState: String(data.freshness || 'fresh').replaceAll('_', ' '), sampleTime: formatTime(data.sampleTime), cloudTime: formatTime(data.cloudTime),
    nodeTraceLabel: data.nodeFeed === 'firebase' ? 'SOMCHAI MOCK FEED · FIREBASE' : data.nodeFreshness === 'sample' ? 'NODE TELEMETRY · DEMO SAMPLE' : data.nodeFreshness === 'fresh' ? 'NODE TELEMETRY · LIVE' : data.nodeFreshness === 'stale' ? 'NODE TELEMETRY · STALE' : data.nodeFreshness === 'offline' ? 'NODE TELEMETRY · OFFLINE' : 'NODE TELEMETRY · WAITING',
    nodeTraceDetail: data.nodeFeed === 'firebase' ? `${data.nodeDistanceState === 'invalid' ? 'Distance invalid · ' : ''}Fetched every 5 sec · sensor time unknown` : 'Updates automatically when Gateway data arrives',
    nodeTraceSource: data.nodeSourceId || data.sourceId || '—', nodeTraceSeq: data.sourceSeq ?? '—',
    nodeTraceDistance: (scenario === 'live' ? data.distanceCm ?? (data.nodeFreshness === 'sample' ? data.obstacle : null) : data.obstacle) ?? '—',
    nodeTraceTimeLabel: data.nodeFeed === 'firebase' ? 'FETCHED AT' : 'CLOUD RECEIVED', nodeTraceTime: formatTime(data.nodeCloudTime),
    nodeObstacleFlag: data.nodeObstacle == null ? '—' : data.nodeObstacle ? 'Detected' : 'No flag',
    nodeFallFlag: data.nodeFallAlert == null ? '—' : data.nodeFallAlert ? 'Observed' : 'No flag',
    nodeFallBannerCopy: nodeFall ? `Firebase reported a fall flag for Node ${data.nodeSourceId}, seq ${data.nodeFallEventSeq ?? data.sourceSeq}. Sensor time is unknown; please check on them.` : '',
    nodeDarkFlag: data.nodeDark == null ? '—' : data.nodeDark ? 'Dark' : 'Not dark',
    nodePulseFlag: data.nodePulseOk == null ? '—' : data.nodePulseOk ? 'OK' : 'Invalid',
    nodeTiltValue: data.nodeTiltDeg == null ? '—' : `${data.nodeTiltDeg}°`,
    gpsAvailability: gpsValid ? '● GPS valid' : '● GPS unavailable', locationLabel: gpsValid ? 'Validated GPS position' : 'Waiting for a valid GPS fix', locationCoordinates: gpsValid ? `${Number(data.latitude).toFixed(6)}°, ${Number(data.longitude).toFixed(6)}°${data.gpsAccuracy != null ? ` · Accuracy ±${data.gpsAccuracy} m` : ''}` : 'Coordinates hidden because fix_valid is false or stale', gpsTimestamp: gpsValid ? formatTime(data.sampleTime || data.cloudTime) : 'Unavailable', markerStatus: gpsValid ? 'Updated just now' : 'No live GPS reading',
    bannerTitle: data.alertType, bannerCopy: data.alertType === 'SOS button pressed' ? 'The user triggered a manual SOS alert.' : scenario === 'live' ? 'A possible fall event was reported. Please check on the user.' : 'Simulated cane motion suggests a possible drop. Please check on the user.',
    cautionLabel: highHeart ? 'HEART RATE CAUTION' : lowLight ? 'LOW LIGHT CAUTION' : 'OBSTACLE FLAG',
    cautionTitle: highHeart ? `High heart rate: ${data.heart} BPM` : lowLight ? `Dark environment${lightValid ? ` · ${data.light}${data.nodeFeed === 'firebase' ? '%' : ' lux'}` : ''}` : `Obstacle reported${data.distanceCm != null ? ` · ${data.distanceCm} cm` : ''}`,
    cautionCopy: data.nodeFeed === 'firebase' ? 'Reported by the Somchai mock feed; sensor time unknown. Please check the user.' : highHeart ? 'Please check how the user is feeling.' : 'Visibility may be limited. Please check the surroundings.',
    caregiverInitials: session?.name?.split(/\s+/).slice(0,2).map((x)=>x[0]).join('').toUpperCase() || 'CG', caregiverName: session?.name || 'Caregiver', caregiverEmail: session?.email || 'Signed in securely', navAlertCount: alertCount,
    alertPageStatus: data.emergency ? acknowledged ? '1 active · acknowledged' : '1 active emergency' : nodeFall ? 'Fall flag · mock feed' : 'No active emergency',
    modalTitle: data.alertType, modalLead: data.alertType === 'SOS button pressed' ? 'The user manually triggered an SOS alert. Please contact them or verify their latest location.' : scenario === 'live' ? 'A possible fall event was reported. Please contact the user or verify their location.' : 'Simulated cane motion suggests a possible drop. Please contact the user or verify their location.', modalDevice: `${person.device_id} · ${data.sourceId || person.device_id}`, modalTime: data.eventTime || 'Unavailable', modalLocation: gpsValid ? 'Validated GPS position available' : 'GPS unavailable or invalid', modalCoordinates: gpsValid ? `${Number(data.latitude).toFixed(6)}°, ${Number(data.longitude).toFixed(6)}°` : 'Coordinates are hidden because fix_valid is false or the fix is stale.',
    personFormMessage: formMessage,
  };
  const options = { replace(node) {
    if (node.type !== 'tag' || !node.attribs) return;
    const id = node.attribs.id;
    const attrs = attributesToProps(node.attribs);
    const render = (extra = {}, children = undefined) => React.createElement(node.name, { ...attrs, ...extra }, children === undefined ? domToReact(node.children, options) : children);
    if (node.attribs['data-page']) return render({ className: `${attrs.className || ''} ${node.attribs['data-page'] === page ? 'active' : ''}`.trim(), onClick: () => navigate(node.attribs['data-page']) });
    if (id === 'page-overview' || id === 'page-alerts') return render({ className: `page ${page === (id === 'page-overview' ? 'overview' : 'alerts') ? 'active' : ''}` });
    if (id === 'personSelect') return <select id={id} aria-label="เลือกผู้ที่อยู่ในการดูแล" value={personId} onChange={(event) => setPersonId(event.target.value)}>{(people.length ? people : [initialPerson]).map((item) => <option key={item.device_id} value={item.device_id}>{item.display_name}</option>)}</select>;
    if (id === 'scenarioSelect') return <select id={id} value={scenario} onChange={(event) => { setScenario(event.target.value); setAcknowledged(false); }}>{Object.entries(scenarioLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>;
    if (id === 'safetyCard') return render({ className: `safety-card state-${data.state}` });
    if (id === 'nodeTraceLabel') return render({ className: data.nodeFreshness === 'sample' ? 'sample-label' : '' }, overrides[id]);
    if (id === 'safetyStatusIcon') return render({}, <><Icon name={data.state === 'safe' ? 'shield' : data.state === 'offline' || data.state === 'node' ? 'wifi' : 'alert'} /><span className="pulse-ring" /></>);
    if (id === 'emergencyBanner') return render({ hidden: !data.emergency });
    if (id === 'nodeFallBanner') return render({ hidden: !nodeFall || data.emergency });
    if (id === 'cautionBanner') return render({ hidden: !(data.state === 'warning' && (highHeart || lowLight || nodeObstacle)) });
    if (id === 'nodeExtra') return render({ hidden: data.nodeFeed !== 'firebase' });
    if (id === 'nodeFallFlag' || id === 'nodeObstacleFlag') return render({ className: id === 'nodeFallFlag' ? nodeFall ? 'is-alert' : '' : nodeObstacle ? 'is-alert' : '' }, overrides[id]);
    if (id === 'heartCard' || id === 'lightCard') return render({ className: `metric-card ${(id === 'heartCard' && highHeart) || (id === 'lightCard' && lowLight) ? 'warning-metric' : ''}` });
    if (id === 'webAiCard') return render({ className: `ai-summary-card ai-${webAiState}` });
    if (id === 'webAiStatus') return render({ className: `status-chip ${webAiState === 'recent' ? 'status-normal' : webAiState === 'demo' ? 'status-warning' : 'status-muted'}` }, overrides[id]);
    if (id === 'aiSummaryCard') return render({ className: `ai-summary-card ai-${aiState}`, hidden: scenario !== 'live' || !data.aiRecordPresent });
    if (id === 'aiStatus') return render({ className: `status-chip ${aiState === 'recent' ? 'status-normal' : aiState === 'old' || aiState === 'invalid' || aiState === 'demo' ? 'status-warning' : 'status-muted'}` }, overrides[id]);
    if (id === 'heartVisual' || id === 'movementVisual' || id === 'lightVisual') return scenario === 'live' ? <div className="metric-live-note">{data.nodeFeed === 'firebase' ? 'Single Node reading · no trend available' : data.hasTelemetry ? 'Trend data unavailable' : 'Waiting for caregiver sensor data'}</div> : render();
    if (id === 'heartChip' || id === 'lightChip') return render({ className: `status-chip ${id === 'heartChip' ? highHeart ? 'status-danger' : !heartValid ? 'status-muted' : 'status-normal' : lowLight ? 'status-warning' : !lightValid ? 'status-muted' : 'status-normal'}` }, overrides[id]);
    if (id === 'gpsAvailability') return render({ className: `gps-live ${gpsValid ? '' : 'gps-invalid'}` }, overrides[id]);
    if (id === 'overviewMapLegend') return render({}, gpsValid ? <><span className="gps-dot" />Latest GPS position</> : 'Illustrative map · no GPS position');
    if (id === 'overviewMapsLink' || (node.name === 'a' && attrs.className?.includes('maps-link'))) return render({ href: mapsHref, 'aria-disabled': !gpsValid, className: `${attrs.className || ''} ${gpsValid ? '' : 'disabled-link'}`.trim(), hidden: id !== 'overviewMapsLink' && !gpsValid });
    if (id === 'recentActivity') return render({}, <ActivityList scenario={scenario} data={data} />);
    if (id === 'activeAlertArea') return render({}, <AlertArea data={data} person={person} acknowledged={acknowledged} onDetails={() => setAlertModal(true)} onAcknowledge={acknowledge} />);
    if (id === 'alertHistoryBody') return render({}, data.recentEvents?.length ? data.recentEvents.slice(0,20).map((event) => <tr key={event.event_id}><td><span className="table-event danger"><Icon name="alert" />{eventLabel(event.event_type)}</span><small className="event-id">{event.event_id}</small></td><td>{event.source_id || event.device_id || 'Unknown'}</td><td>{formatTime(event.occurred_at_utc)}</td><td>{event.gps?.fix_valid ? `${Number(event.gps.lat_deg).toFixed(5)}, ${Number(event.gps.lon_deg).toFixed(5)}` : 'GPS unavailable'}</td><td><span className="status-chip status-muted">{event.delivery_state || 'unknown'}</span></td></tr>) : <tr><td colSpan="5">No alert records yet</td></tr>);
    if (id === 'peopleList') return render({}, (people.length ? people : [initialPerson]).map((item) => <button type="button" className={`person-list-item ${item.device_id === personId ? 'active' : ''}`} key={item.device_id} onClick={() => { setPersonId(item.device_id); setPeopleModal(false); }}><span>{item.display_name.slice(0,2).toUpperCase()}</span><div><strong>{item.display_name}</strong><small>{item.relationship || 'Person in care'} · {item.device_id}</small></div><i>{item.device_id === personId ? 'กำลังดู' : 'เลือก'}</i></button>));
    if (id === 'personForm') return render({ onSubmit: addPerson });
    if (id === 'alertModal' || id === 'peopleModal') return render({ hidden: id === 'alertModal' ? !alertModal : !peopleModal, onClick: (event) => { if (event.target === event.currentTarget) id === 'alertModal' ? setAlertModal(false) : setPeopleModal(false); } });
    if (id === 'toast') return render({ hidden: !toast }, <><Icon name="check" /><div><strong>{toast ? toast.split('.')[0] : ''}</strong><span>{toast?.includes('.') ? toast.slice(toast.indexOf('.')+1).trim() : ''}</span></div></>);
    if (id === 'mobileAlertDot' || id === 'notificationDot') return render({ hidden: !alertCount });
    if (id === 'bellButton') return render({ onClick: () => navigate('alerts') });
    if (id === 'managePeopleButton') return render({ onClick: () => setPeopleModal(true) });
    if (id === 'logoutButton') return render({ onClick: logout });
    if (id === 'closePeopleModal') return render({ onClick: () => setPeopleModal(false) });
    if (id === 'closeModal') return render({ onClick: () => setAlertModal(false) });
    if (id === 'viewAlertButton') return render({ onClick: () => setAlertModal(true) });
    if (id === 'acknowledgeButton') return render({ onClick: acknowledge });
    if (id === 'overviewMap') return render({ style: data.state === 'offline' ? { filter: 'saturate(.55)' } : undefined });
    if (id === 'alertPageStatus') return render({ className: `status-chip ${data.emergency || nodeFall ? 'status-danger' : 'status-normal'}` }, overrides[id]);
    if (id === 'locationMarker') return render({ hidden: !gpsValid }, domToReact(node.children, { replace(child) { if (child.name === 'div' && child.attribs?.class === 'marker-label') return <div className="marker-label"><strong>{person.display_name}'s Smart Cane</strong><span>{overrides.markerStatus}</span></div>; } }));
    if (Object.hasOwn(overrides, id)) return render({}, overrides[id]);
  }};
  return parse(markup, options);
}

createRoot(document.getElementById('root')).render(<App />);
