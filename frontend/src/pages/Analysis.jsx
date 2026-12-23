import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import TopNavBar from '../components/TopNavBar';
import Footer from '../components/Footer';
import { track } from '@vercel/analytics';

const MAX_INPUT_LENGTH = 2000;

const SAMPLE_CASE = "55 year old male, severe chest pain, diabetic, smoker.";

// A saved backend response for SAMPLE_CASE, shown before the first analysis
const SAMPLE_RESPONSE = {
    "severity": "CRITICAL",
    "red_flags": [
        {
            "severity": "CRITICAL",
            "flag": "Probable ACS",
            "reasoning": "Chest symptoms + cardiac risk factors",
            "confidence": 0.85
        },
        {
            "severity": "MEDIUM",
            "flag": "Missing key data (duration, onset)",
            "reasoning": "Critical clinical data absent for risk stratification",
            "confidence": 0.85
        }
    ],
    "differential": [
        {
            "condition": "Acute Coronary Syndrome",
            "probability": "HIGH",
            "reasoning": "symptoms:severe chest pain + age:55 + conditions:diabetes + habits:smoker"
        },
        {
            "condition": "Aortic Dissection",
            "probability": "LOW",
            "reasoning": "symptoms:severe chest pain + age:55"
        },
        {
            "condition": "Pulmonary Embolism",
            "probability": "LOW",
            "reasoning": "symptoms:severe chest pain + age:55"
        },
        {
            "condition": "Esophageal Spasm",
            "probability": "LOW",
            "reasoning": "symptoms:severe chest pain + age:55"
        }
    ],
    "recommendations": [
        "Initiate ACS protocol immediately.",
        "Obtain immediate 12-lead ECG and serial troponin levels.",
        "Obtain exact pain onset and duration from the patient.",
        "Urgent cardiology consultation for severe chest pain in a diabetic smoker."
    ],
    "data_quality": "MEDIUM",
    "consistency_notes": [
        "Missing: chest pain onset",
        "Missing: pain duration"
    ],
    "disclaimer": "Decision support only. Not a diagnosis.",
    "timestamp": "2026-12-23T17:38:54.269053+00:00",
    "requires_verification": false
};

const AGENTS = [
    { id: 'intake', label: 'Intake Processor', icon: 'input', doneFirst: true },
    { id: 'ddx', label: 'Differential (DDx)', icon: 'memory', pulse: 'ddx' },
    { id: 'redflag', label: 'Red Flag Scan', icon: 'radar', pulse: 'redflag' },
    { id: 'consist', label: 'Data Consistency', icon: 'fact_check' },
    { id: 'summary', label: 'Report Synthesis', icon: 'summarize' },
];

function AgentRow({ agent, status }) {
    const isCompleted = status === 'COMPLETED';
    const isProcessing = status === 'PROCESSING' || status === 'ANALYZING';
    const isIdle = status === 'IDLE';
    const color = isCompleted ? '#3cd7ff' : isProcessing && agent.pulse === 'redflag' ? '#ff544b'
        : isProcessing ? '#3cd7ff' : 'rgba(122,144,176,0.4)';
    const pulseCss = isProcessing ? (agent.pulse === 'redflag' ? { animation: 'redflag-pulse 2s infinite' } : { animation: 'ddx-pulse 2s infinite' }) : {};

    return (
        <div style={{
            display: 'flex', alignItems: 'center', gap: '12px',
            fontFamily: "'JetBrains Mono',monospace", fontSize: '13px',
            padding: isProcessing ? '8px' : '4px 8px',
            margin: isProcessing ? '0 -8px' : '0 0',
            background: isProcessing && agent.pulse === 'redflag' ? 'rgba(255,84,75,0.06)'
                : isProcessing ? 'rgba(60,215,255,0.06)' : 'transparent',
            border: isProcessing ? `1px solid ${color}22` : 'none',
            opacity: isIdle ? 0.45 : 1,
            ...pulseCss,
        }}>
            <div style={{
                width: '24px', height: '24px', borderRadius: '50%', border: `1px solid ${color}`,
                display: 'flex', alignItems: 'center', justifyContent: 'center', color,
                boxShadow: isProcessing ? `0 0 8px ${color}` : 'none'
            }}>
                <span className="material-symbols-outlined" style={{
                    fontSize: '13px',
                    animation: isProcessing ? 'spin 1.5s linear infinite' : 'none'
                }}>
                    {isCompleted ? 'check' : isIdle ? 'pending' : agent.icon}
                </span>
            </div>
            <span style={{ flex: 1, color: isIdle ? 'var(--text-dim)' : isProcessing && agent.pulse === 'redflag' ? '#ff544b' : isProcessing ? '#3cd7ff' : 'var(--text)' }}>
                {agent.label}
            </span>
            <span className="label-caps" style={{ color, animation: isProcessing ? 'pulse-opacity 1.5s ease infinite' : 'none' }}>
                {status}
            </span>
        </div>
    );
}

function transformApiResponse(data) {
    if (!data) return null;

    const topCondition = data.differential?.[0]?.condition || 'Unknown';
    const sev = data.severity || 'UNKNOWN';
    // Probability is how likely it is, not how dangerous, so only use alarm colors for urgent cases
    const probColor = sev === 'CRITICAL' || sev === 'HIGH'
        ? { HIGH: '#ED1C24', MEDIUM: '#f97316', LOW: '#fbbf24' }
        : { HIGH: '#3cd7ff', MEDIUM: '#a2e7ff', LOW: '#8991a2' };
    const notes = data.consistency_notes || [];
    const pick = prefix => notes.filter(n => n.startsWith(prefix)).map(n => n.slice(prefix.length).trim());
    const contradictions = pick('Contradiction:');
    const missing = pick('Missing:');

    return {
        severity: sev,
        headline: topCondition,
        subheadline: sev === 'CRITICAL'
            ? 'Critical risk detected — urgent evaluation required'
            : sev === 'HIGH'
                ? 'High-risk features present — prompt evaluation needed'
                : sev === 'LOW'
                    ? 'No warning signs found — likely a common condition'
                    : 'Risk factors identified — clinical review recommended',
        dataQuality: data.data_quality || 'UNKNOWN',
        dataQualityNote: contradictions.length
            ? '(conflicting information found)'
            : missing.length ? `(${missing.length} detail${missing.length > 1 ? 's' : ''} missing)` : '(no gaps found)',
        // Missing data has its own panel
        redFlags: (data.red_flags || []).filter(f => !/^missing/i.test(f.flag)),
        differential: data.differential?.map((d, i) => ({
            rank: String(i + 1).padStart(2, '0'),
            condition: d.condition,
            reasoning: d.reasoning,
            probability: d.probability,
            probColor: probColor[d.probability] || '#8991a2',
            border: probColor[d.probability] || '#8991a2',
        })) || [],
        actions: data.recommendations || [],
        missing,
        contradictions,
        questions: data.follow_up_questions || [],
        timestamp: data.timestamp,
        disclaimer: data.disclaimer,
        requiresVerification: data.requires_verification || false,
    };
}

export default function Analysis() {
    const [caseText, setCaseText] = useState(() =>
        sessionStorage.getItem('medsignal_case') || SAMPLE_CASE
    );

    useEffect(() => {
        const stored = sessionStorage.getItem('medsignal_case');
        if (stored) { setCaseText(stored); sessionStorage.removeItem('medsignal_case'); }
    }, []);
    const [agentStatuses, setAgentStatuses] = useState({
        intake: 'IDLE', ddx: 'IDLE', redflag: 'IDLE', consist: 'IDLE', summary: 'IDLE'
    });
    const [result, setResult] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [answers, setAnswers] = useState({});
    const resultsRef = useRef(null);

    // On small screens the result sits below the input, so bring it into view
    useEffect(() => {
        if ((result || error) && window.matchMedia('(max-width: 1023px)').matches) {
            resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    }, [result, error]);

    async function runAnalysis(caseText) {
        if (!caseText.trim() || loading) return;
        setAnswers({});
        setResult(null);
        setError('');
        setLoading(true);
        setAgentStatuses({ intake: 'PROCESSING', ddx: 'IDLE', redflag: 'IDLE', consist: 'IDLE', summary: 'IDLE' });

        // Analytics - safe metadata only
        track('analyze_started', { case_length: caseText.length });
        const startTime = Date.now();

        try {
            const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000';
            const response = await fetch(`${API}/analyze/stream`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ case: caseText }),
            });

            if (!response.ok) {
                const body = await response.json().catch(() => null);
                throw new Error(typeof body?.detail === 'string' ? body.detail : 'Analysis failed. Please try again.');
            }

            let gotResult = false;
            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                const events = buffer.split('\n\n');
                buffer = events.pop() || '';

                for (const event of events) {
                    if (!event.trim()) continue;
                    const eventType = event.match(/event: (\w+)/)?.[1];
                    const dataMatch = event.match(/data: (.+)/);
                    if (!dataMatch) continue;
                    const data = JSON.parse(dataMatch[1]);

                    if (eventType === 'status') {
                        setAgentStatuses(prev => ({
                            ...prev,
                            [data.agent]: data.status === 'PROCESSING' ? 'PROCESSING' : 'COMPLETED'
                        }));
                    }
                    if (eventType === 'error') {
                        throw new Error(data.message);
                    }
                    if (eventType === 'result') {
                        gotResult = true;
                        const duration = Date.now() - startTime;
                        track('analyze_completed', {
                            severity: data.severity,
                            red_flag_count: data.red_flags?.length || 0,
                            data_quality: data.data_quality,
                            duration_ms: duration,
                        });
                        setResult({ ...transformApiResponse(data), caseText });
                    }
                }
            }
            if (!gotResult) throw new Error('The connection ended early. Please try again.');
        } catch (err) {
            track('analyze_failed');
            console.error("Stream failed:", err);
            setResult(null);
            setError(err instanceof TypeError ? 'Could not reach the server. Please try again.' : err.message);
            setAgentStatuses({ intake: 'IDLE', ddx: 'IDLE', redflag: 'IDLE', consist: 'IDLE', summary: 'IDLE' });
        } finally {
            setLoading(false);
        }
    }

    const answered = (result?.questions || []).filter(q => answers[q]?.trim());
    const updatedCase = answered.length
        ? `${result.caseText.trim()}\n\n${answered.map(q => `Q: ${q}\nA: ${answers[q].trim()}`).join('\n')}`
        : '';
    const updateTooLong = updatedCase.length > MAX_INPUT_LENGTH;

    function submitAnswers(e) {
        e.preventDefault();
        if (!updatedCase || updateTooLong) return;
        setCaseText(updatedCase);
        runAnalysis(updatedCase);
    }

    function exportReport() {
        const lines = [
            'MEDSIGNAL REPORT', result.timestamp, '',
            `Case: ${result.caseText}`, '',
            `Severity: ${result.severity}`, `Data quality: ${result.dataQuality}`, '',
            'Red flags:', ...(result.redFlags.length ? result.redFlags.map(f => `- [${f.severity}] ${f.flag}: ${f.reasoning}`) : ['- None found']), '',
            'Differential diagnosis:', ...result.differential.map(d => `${d.rank}. ${d.condition} (${d.probability}): ${d.reasoning}`), '',
            'Recommended actions:', ...result.actions.map((a, i) => `${i + 1}. ${a}`), '',
            ...(result.contradictions.length ? ['Conflicting information:', ...result.contradictions.map(c => `- ${c}`), ''] : []),
            ...(result.missing.length ? ['Missing information:', ...result.missing.map(m => `- ${m}`), ''] : []),
            result.disclaimer,
        ];
        const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'medsignal-report.txt';
        link.click();
        URL.revokeObjectURL(url);
    }

    const showSample = !result && !loading && !error;
    const r = result || transformApiResponse(SAMPLE_RESPONSE);
    const severityConfig = {
        CRITICAL: { color: '#ffb4ab', border: 'rgba(255,180,171,0.6)', shadow: 'rgba(255,180,171,0.1)', label: 'CRITICAL' },
        HIGH: { color: '#f97316', border: 'rgba(249,115,22,0.6)', shadow: 'rgba(249,115,22,0.1)', label: 'HIGH RISK' },
        MEDIUM: { color: '#fbbf24', border: 'rgba(251,191,36,0.6)', shadow: 'rgba(251,191,36,0.1)', label: 'MODERATE RISK' },
        LOW: { color: '#22c55e', border: 'rgba(34,197,94,0.6)', shadow: 'rgba(34,197,94,0.1)', label: 'LOW RISK' },
    };
    const sev = severityConfig[r.severity] || severityConfig.LOW;
    return (
        <div style={{ minHeight: '100vh', position: 'relative' }}>
            <TopNavBar />
            <div style={{
                position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 0,
                backgroundImage: 'radial-gradient(rgba(255,255,255,0.04) 1px, transparent 1px)',
                backgroundSize: '32px 32px'
            }} />

            <main className="grid grid-cols-1 lg:grid-cols-[minmax(260px,400px)_minmax(0,1fr)] gap-4 px-4 md:px-6 pt-[88px] pb-6" style={{
                position: 'relative', zIndex: 1, maxWidth: '1440px', margin: '0 auto',
                minHeight: '100vh', alignContent: 'start'
            }}>

                {/* LEFT COLUMN */}
                <section style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

                    {/* Input panel */}
                    <div className="panel" style={{ padding: '16px', borderLeft: '2px solid #00d2fd' }}>
                        <div className="label-caps" style={{
                            color: '#00d2fd', marginBottom: '16px',
                            display: 'flex', justifyContent: 'space-between', alignItems: 'center'
                        }}>
                            <span>Patient Input</span>
                            <span className="material-symbols-outlined" style={{ fontSize: '16px', color: '#00d2fd' }}>input</span>
                        </div>
                        <textarea
                            value={caseText}
                            onChange={e => setCaseText(e.target.value)}
                            maxLength={MAX_INPUT_LENGTH}
                            placeholder="Enter clinical notes, vitals, or patient history here..."
                            style={{
                                width: '100%', height: '180px', background: 'rgba(0,20,42,0.8)',
                                border: 'none', borderBottom: '1px solid rgba(31,54,81,0.8)',
                                color: 'var(--text)', fontFamily: "'JetBrains Mono',monospace",
                                fontSize: '13px', padding: '8px', resize: 'none', outline: 'none',
                                lineHeight: 1.5,
                            }}
                        />
                        <button className="btn-primary"
                            onClick={() => runAnalysis(caseText)}
                            disabled={loading}
                            style={{
                                width: '100%', marginTop: '12px', padding: '12px',
                                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                                opacity: loading ? 0.7 : 1, cursor: loading ? 'wait' : 'pointer'
                            }}>
                            {loading ? 'ANALYZING...' : 'ANALYZE'}
                            <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>arrow_forward</span>
                        </button>
                    </div>

                    {/* Agent Status */}
                    <div className="panel" style={{ padding: '16px' }}>
                        <div className="label-caps" style={{ color: '#8991a2', marginBottom: '16px' }}>Agent Status</div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            {AGENTS.map(a => (
                                <AgentRow key={a.id} agent={a} status={agentStatuses[a.id]} />
                            ))}
                        </div>
                    </div>
                </section>

                {/* RIGHT COLUMN */}
                <section ref={resultsRef} style={{ scrollMarginTop: '80px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '16px' }}>

                    {/* Header */}
                    <AnimatePresence>
                        {result && (
                            <motion.div initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }}
                                style={{
                                    display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px',
                                    borderBottom: '1px solid rgba(31,54,81,0.8)', paddingBottom: '16px'
                                }}>
                                <div style={{
                                    border: `1px solid ${sev.border}`, padding: '16px 20px',
                                    boxShadow: `0 0 15px ${sev.shadow}`, flex: '1 1 260px'
                                }}>
                                    <div style={{
                                        fontFamily: "'Space Grotesk',sans-serif", fontWeight: 600, fontSize: '22px',
                                        color: sev.color, display: 'flex', alignItems: 'center', gap: '8px'
                                    }}>
                                        {sev.label}: {r.headline}
                                    </div>
                                    <div style={{
                                        fontFamily: "'Space Grotesk',sans-serif", fontSize: '16px',
                                        color: sev.color, opacity: 0.9, marginTop: '4px'
                                    }}>
                                        {r.subheadline}
                                    </div>
                                </div>
                                <div style={{
                                    border: '1px solid rgba(60,215,255,0.15)', padding: '8px 12px',
                                    display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px', opacity: 0.75
                                }}>
                                    <div className="label-caps" style={{ color: '#3cd7ff' }}>DATA QUALITY: {r.dataQuality}</div>
                                    <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: '10px', color: '#8991a2' }}>{r.dataQualityNote}</div>
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>

                    {!result && (
                        <div className="panel" role={error ? 'alert' : 'status'} style={{
                            padding: '16px', borderLeft: `2px solid ${error ? '#ED1C24' : '#00d2fd'}`,
                            fontFamily: "'JetBrains Mono',monospace", fontSize: '13px', color: 'var(--text)'
                        }}>
                            {error || (loading
                                ? 'Analyzing. This usually takes about 5 seconds.'
                                : 'SAMPLE RESULT: this is an example, not your case. Press Analyze to get your own.')}
                        </div>
                    )}

                    {(result || showSample) && (<>
                    {result?.questions.length > 0 && (
                        <form className="panel" onSubmit={submitAnswers} style={{
                            padding: '16px', borderLeft: '2px solid #00d2fd',
                            fontFamily: "'JetBrains Mono',monospace", fontSize: '13px', color: 'var(--text)',
                            display: 'flex', flexDirection: 'column', gap: '12px'
                        }}>
                            <div className="label-caps" style={{ color: '#00d2fd' }}>A few details could improve this result</div>
                            <div style={{ fontSize: '11px', color: '#8991a2' }}>
                                {result.severity === 'CRITICAL' || result.severity === 'HIGH'
                                    ? 'If this is happening now, get medical help first. Do not wait to answer these.'
                                    : 'Optional. Answer any you can, then update the result.'}
                            </div>
                            {result.questions.map(q => (
                                <label key={q} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                    {q}
                                    <input
                                        type="text"
                                        maxLength={200}
                                        value={answers[q] || ''}
                                        onChange={e => setAnswers(prev => ({ ...prev, [q]: e.target.value }))}
                                        style={{
                                            background: 'rgba(0,20,42,0.8)', border: '1px solid rgba(31,54,81,0.8)',
                                            color: 'var(--text)', fontFamily: 'inherit', fontSize: '13px', padding: '8px'
                                        }}
                                    />
                                </label>
                            ))}
                            {updateTooLong && <div role="alert" style={{ color: '#f97316' }}>Your case and answers are over {MAX_INPUT_LENGTH} characters. Please shorten them.</div>}
                            <button type="submit" className="btn-primary" disabled={!updatedCase || updateTooLong}
                                style={{ alignSelf: 'flex-start', padding: '10px 16px', opacity: !updatedCase || updateTooLong ? 0.5 : 1 }}>
                                UPDATE RESULT
                            </button>
                        </form>
                    )}

                    {r.requiresVerification && (
                        <div className="panel" role="alert" style={{
                            padding: '16px', borderLeft: '2px solid #f97316',
                            fontFamily: "'JetBrains Mono',monospace", fontSize: '13px', color: 'var(--text)'
                        }}>
                            <div className="label-caps" style={{ color: '#f97316', marginBottom: '8px' }}>Conflicting information: verify with the patient</div>
                            {r.contradictions.map(c => <div key={c}>— {c}</div>)}
                        </div>
                    )}

                    {/* Red Flags */}
                    <div className="panel" style={{ padding: '16px', borderLeft: '2px solid #ED1C24' }}>
                        <div className="label-caps" style={{
                            color: '#ED1C24', marginBottom: '16px',
                            display: 'flex', alignItems: 'center', gap: '6px'
                        }}>
                            <span className="material-symbols-outlined" style={{ fontSize: '13px' }}>flag</span>
                            Red Flags
                        </div>
                        
                        <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                            {r.redFlags.length === 0 && <li style={{ fontSize: '13px', color: '#8991a2' }}>None found</li>}
                            {r.redFlags.map((f, i) => (
                                <li key={i} style={{
                                    display: 'flex',
                                    alignItems: 'flex-start',
                                    gap: '12px',
                                    background: 'rgba(31,54,81,0.25)',
                                    padding: '12px',
                                    border: '1px solid rgba(31,54,81,0.5)'
                                }}>
                                    <span style={{ color: '#ED1C24', fontWeight: 700, fontSize: '18px', lineHeight: 1 }}>—</span>
                                    <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: '13px', color: 'var(--text)' }}>
                                        <span style={{ fontWeight: 700 }}>{f.flag}</span>
                                        <span style={{ color: severityConfig[f.severity]?.color, fontSize: '10px', marginLeft: '8px' }}>
                                            {f.severity} · {Math.round(f.confidence * 100)}% CONFIDENCE
                                        </span>
                                        <span style={{ display: 'block', fontSize: '11px', color: '#8991a2', marginTop: '4px', lineHeight: 1.5 }}>{f.reasoning}</span>
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>

                    {/* DDx Table */}
                    <div className="panel" style={{ padding: '16px' }}>
                        <div className="label-caps" style={{
                            color: '#8991a2', marginBottom: '16px',
                            display: 'flex', alignItems: 'center', gap: '6px'
                        }}>
                            <span className="material-symbols-outlined" style={{ fontSize: '13px' }}>format_list_numbered</span>
                            Differential Diagnosis (Ranked)
                        </div>
                        <table style={{
                            width: '100%',
                            tableLayout: 'fixed', // CHANGED: forces consistent column widths
                            borderCollapse: 'separate',
                            borderSpacing: '0 12px',
                            fontFamily: "'JetBrains Mono',monospace",
                            fontSize: '13px'
                        }}>
                            <thead>
                                <tr>
                                    <th style={{ width: '52px', textAlign: 'left', padding: '4px 8px', color: '#8991a2' }}>RANK</th>
                                    <th style={{ textAlign: 'left', padding: '4px 8px', color: '#8991a2' }}>Condition & Reasoning</th>
                                    <th style={{ width: '104px', textAlign: 'right', padding: '4px 8px', color: '#8991a2' }}>Probability</th>
                                </tr>
                            </thead>
                            <tbody>
                                {r.differential?.map(d => (
                                    <tr key={d.rank} style={{
                                        background: 'rgba(31,54,81,0.12)',
                                        verticalAlign: 'middle' // CHANGED: fixes uneven row alignment
                                    }}>
                                        <td style={{
                                            width: '52px',
                                            padding: '16px 12px',
                                            borderLeft: `4px solid ${d.border}`,
                                            fontWeight: 700,
                                            color: d.border,
                                            verticalAlign: 'middle' // CHANGED
                                        }}>
                                            {d.rank}
                                        </td>
                                        <td style={{
                                            padding: '16px 12px',
                                            verticalAlign: 'middle'
                                        }}>
                                            <div style={{
                                                fontWeight: 700,
                                                fontSize: '14px',
                                                overflowWrap: 'anywhere',
                                                color: 'var(--text)',
                                                marginBottom: '4px'
                                            }}>
                                                {d.condition}
                                            </div>

                                            <div style={{
                                                fontSize: '11px',
                                                color: '#8991a2',
                                                lineHeight: 1.5
                                            }}>
                                                → {d.reasoning.replace(/\w+:/g, '').replace(/\+/g, '·').trim()}
                                            </div>
                                        </td>
                                        <td style={{
                                            width: '104px',
                                            padding: '16px 12px',
                                            textAlign: 'right',
                                            verticalAlign: 'middle'
                                        }}>
                                            <div style={{
                                                fontWeight: 700,
                                                color: d.probColor
                                            }}>
                                                {d.probability}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {/* Actions + Missing */}
                    <div className="grid grid-cols-1 md:grid-cols-[2fr_1fr] gap-4">
                        <div className="panel" style={{ padding: '16px' }}>
                            <div className="label-caps" style={{
                                color: '#00d2fd', marginBottom: '16px',
                                display: 'flex', alignItems: 'center', gap: '6px'
                            }}>
                                <span className="material-symbols-outlined" style={{ fontSize: '13px' }}>play_circle</span>
                                Recommended Actions
                            </div>
                            <div style={{
                                display: 'flex', flexDirection: 'column', gap: '12px',
                                fontFamily: "'JetBrains Mono',monospace", fontSize: '13px'
                            }}>
                                {r.actions?.map((a, i) => (
                                    <div key={i} style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
                                        <span style={{
                                            border: '1px solid rgba(0,210,253,0.5)', color: '#00d2fd',
                                            padding: '1px 6px', fontSize: '10px', fontWeight: 700, marginTop: '1px', flexShrink: 0
                                        }}>
                                            {String(i + 1).padStart(2, '0')}
                                        </span>
                                        <span style={{ color: 'var(--text)' }}>{a}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                        <div className="panel" style={{ padding: '16px', borderLeft: '2px solid #fbbf24', opacity: 0.8 }}>
                            <div className="label-caps" style={{
                                color: '#fbbf24', marginBottom: '12px', fontSize: '10px',
                                display: 'flex', alignItems: 'center', gap: '4px'
                            }}>
                                <span className="material-symbols-outlined" style={{ fontSize: '11px' }}>help_outline</span>
                                Missing Information
                            </div>
                            <div style={{
                                fontFamily: "'JetBrains Mono',monospace", fontSize: '12px',
                                color: 'var(--text)', display: 'flex', flexDirection: 'column', gap: '4px'
                            }}>
                                {r.missing.length ? r.missing.map(m => <div key={m}>— {m}</div>) : 'Nothing important missing'}
                            </div>
                        </div>
                    </div>

                    {/* Disclaimer */}
                    <div style={{
                        display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '16px',
                        paddingTop: '16px', borderTop: '1px solid rgba(31,54,81,0.8)'
                    }}>
                        <p style={{
                            fontFamily: "'JetBrains Mono',monospace", fontSize: '9px', color: 'rgba(138,145,162,0.5)',
                            textTransform: 'uppercase', lineHeight: 1.6, maxWidth: '520px'
                        }}>
                            SYSTEM GENERATED ANALYSIS. AI INFERENCES DO NOT CONSTITUTE FINAL MEDICAL ADVICE.
                            CLINICAL CORRELATION AND PHYSICIAN JUDGMENT ARE REQUIRED BEFORE INITIATING TREATMENT PROTOCOLS.
                        </p>
                        <button onClick={exportReport} disabled={!result} style={{
                            flexShrink: 0, background: 'transparent', border: '1px solid #8991a2',
                            color: '#8991a2', fontFamily: "'JetBrains Mono',monospace", fontWeight: 700, fontSize: '10px',
                            letterSpacing: '0.1em', textTransform: 'uppercase', padding: '8px 16px', cursor: result ? 'pointer' : 'not-allowed', opacity: result ? 1 : 0.4,
                            display: 'flex', alignItems: 'center', gap: '6px', transition: 'text-shadow 0.2s'
                        }}
                            onMouseEnter={e => e.currentTarget.style.textShadow = '0 0 8px rgba(188,199,217,0.9)'}
                            onMouseLeave={e => e.currentTarget.style.textShadow = 'none'}>
                            <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>download</span>
                            Export Report
                        </button>
                    </div>
                    </>)}
                </section>
            </main>

            <Footer />
        </div>
    );
}