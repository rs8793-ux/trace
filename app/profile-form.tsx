import { useState } from "react";
import { ChevronLeft, Check, Radio, PanelsTopLeft, Box, GraduationCap, BookOpen } from "lucide-react";
import { type Profile, defaultProfile, majors, uiText } from "@/lib/domain";

// Trace focuses on three directions. Painting and craft stay in the data and the "Other" list only.
const disciplines = [
  { name: "产品与空间设计", hint: "Products, devices and furniture: parts, materials and how they're made", icon: Box },
  { name: "交互与新媒体", hint: "Installations, sensors, projection and creative coding", icon: Radio },
  { name: "平面与视觉设计", hint: "Type, layout, posters, print and visual systems", icon: PanelsTopLeft },
];
const steps = [
  { title: "What do you study?", description: "Trace explains each work through your discipline and checks the sources that matter for it." },
  { title: "Where are you in your studies?", description: "Your stage helps Trace choose the right level of detail." },
  { title: "What brings you to the exhibition?", description: "Choose as many as you like. Your goals guide the observations and exercises." },
  { title: "What would you like to understand?", description: "You can adjust your focus for each visit." },
];
export default function ProfileForm({ initial, onSave, onSkip, onBack }: { initial: Profile | null; onSave: (profile: Profile) => Promise<boolean>; onSkip?: () => void; onBack?: () => void }) {
  const [profile, setProfile] = useState<Profile>(initial || { ...defaultProfile, major: "交互与新媒体", stage: "本科" });
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [other, setOther] = useState(false);
  function toggle(field: "goals" | "focus", value: string) {
    setProfile(current => ({ ...current, [field]: current[field].includes(value) ? current[field].filter(item => item !== value) : [...current[field], value] }));
  }
  async function next() {
    if (step < 3) { setStep(step + 1); return; }
    setBusy(true); setError("");
    try { if (!await onSave(profile)) setError("Your profile could not be saved. Please try again."); }
    catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  return <form className="profile-wizard" onSubmit={event => { event.preventDefault(); next(); }}>
    <header className="wizard-toolbar"><button type="button" className="round-control" aria-label={step ? "Previous question" : "Back"} disabled={!step && !onBack} onClick={() => step ? setStep(step - 1) : onBack?.()}><ChevronLeft size={19}/></button><span>{step + 1} / 4</span>{onSkip ? <button type="button" className="skip-button" disabled={busy} onClick={onSkip}>Skip</button> : <span className="header-spacer"/>}</header>
    <div className="wizard-progress" aria-label={`Step ${step + 1} of 4`}>{steps.map((_, index) => <span key={index} className={index <= step ? "done" : ""}/>)}</div>
    <h1>{steps[step].title}</h1><p className="wizard-description">{steps[step].description}</p>
    {step === 0 && <fieldset className="discipline-choices"><legend className="sr-only">Discipline</legend>{disciplines.map(choice => <label className={`discipline-card ${profile.major === choice.name ? "selected" : ""}`} key={choice.name}><input type="radio" name="major" value={choice.name} checked={profile.major === choice.name} onChange={() => setProfile({ ...profile, major: choice.name })}/><span className="discipline-icon"><choice.icon size={22}/></span><span><strong>{uiText(choice.name)}</strong><small>{choice.hint}</small></span><span className="radio-mark">{profile.major === choice.name && <span/>}</span></label>)}<button type="button" className="text-button more-disciplines" onClick={() => setOther(!other)}>Other disciplines</button>{(other || !disciplines.some(choice => choice.name === profile.major)) && <label className="field-label">Choose a discipline<select value={profile.major} onChange={event => setProfile({ ...profile, major: event.target.value })}>{[...new Set([...majors, profile.major])].map(major => <option key={major} value={major}>{uiText(major)}</option>)}</select></label>}</fieldset>}
    {step === 1 && <fieldset className="stage-choices"><legend className="sr-only">Study stage</legend>{[{ label: "艺考生", hint: "Build foundations and prepare for exams" }, { label: "本科", hint: "Coursework and creative exploration" }, { label: "研究生", hint: "Research and specialist study" }, { label: "自学", hint: "Follow your own interests" }, { label: "在职学习", hint: "Bring observations into your practice" }].map(choice => <label className={`discipline-card ${profile.stage === choice.label ? "selected" : ""}`} key={choice.label}><input type="radio" name="stage" checked={profile.stage === choice.label} onChange={() => setProfile({ ...profile, stage: choice.label })}/><span className="discipline-icon"><GraduationCap size={22}/></span><span><strong>{uiText(choice.label)}</strong><small>{choice.hint}</small></span><span className="radio-mark">{profile.stage === choice.label && <span/>}</span></label>)}</fieldset>}
    {step === 2 && <fieldset className="purpose-choices"><legend className="sr-only">Visit goals</legend>{["学技法", "写作业或展评", "找创作灵感", "备考", "纯兴趣"].map(value => <label className={`purpose-card ${profile.goals.includes(value) ? "selected" : ""}`} key={value}><input type="checkbox" checked={profile.goals.includes(value)} onChange={() => toggle("goals", value)}/><BookOpen size={20}/><span>{uiText(value)}</span><span className="check-mark">{profile.goals.includes(value) && <Check size={15}/>}</span></label>)}</fieldset>}
    {step === 3 && <><fieldset className="focus-choices"><legend className="sr-only">Learning focus</legend>{["怎么做出来的", "构图与色彩", "用了什么技术", "能不能复刻", "历史与语境"].map(value => <label className={`purpose-card ${profile.focus.includes(value) ? "selected" : ""}`} key={value}><input type="checkbox" checked={profile.focus.includes(value)} onChange={() => toggle("focus", value)}/><span>{uiText(value)}</span><span className="check-mark">{profile.focus.includes(value) && <Check size={15}/>}</span></label>)}</fieldset><fieldset className="depth-choice"><legend>Report detail</legend><div className="choice-pills">{["精简", "详细"].map(depth => <label className={profile.depth === depth ? "selected" : ""} key={depth}><input type="radio" name="depth" checked={profile.depth === depth} onChange={() => setProfile({ ...profile, depth: depth as Profile["depth"] })}/>{uiText(depth)}</label>)}</div></fieldset></>}
    {error && <p className="notice error" role="alert">{error}</p>}
    <footer className="wizard-footer"><button className="button primary" disabled={busy}>{busy ? "Saving…" : step === 3 ? initial ? "Save profile" : "Start my Trace" : "Continue"}</button></footer>
  </form>;
}
