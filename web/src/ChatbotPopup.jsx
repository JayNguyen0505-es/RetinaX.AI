import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { MessageCircleQuestionMark } from 'lucide-react'
import { api } from "./api.js";

const GENERAL_KEY = "general";

function contextFor(pathname) {
  const match = pathname.match(/^\/cases\/([^/]+)$/);
  if (!match || match[1] === "new") return { key: GENERAL_KEY, caseId: null };
  return { key: `case:${match[1]}`, caseId: match[1] };
}

export default function ChatbotPopup() {
  const location = useLocation();
  const routeContext = useMemo(() => contextFor(location.pathname), [location.pathname]);
  const [chatMode,setChatMode]=useState('general'),[lang,setLang]=useState('en'),[canExplain,setCanExplain]=useState(false);
  useEffect(()=>{api.contestConfig().then(c=>setCanExplain(c.explain_enabled)).catch(()=>setCanExplain(false));},[]);
  const context={...routeContext,key:chatMode==='explain' && routeContext.caseId?`${routeContext.key}:explain`:routeContext.key};

  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [conversations, setConversations] = useState({ [GENERAL_KEY]: [] });
  const [busyKey, setBusyKey] = useState(null);
  const [errors, setErrors] = useState({});

  const messages = conversations[context.key] || [];
  const busy = busyKey === context.key;
  const error = errors[context.key] || null;

  async function send(e) {
    e?.preventDefault();
    const message = draft.trim();
    if (!message || busy) return;

    const history = messages.map(({ role, content }) => ({ role, content }));
    const nextUserMessage = { role: "user", content: message };

    setConversations((prev) => ({
      ...prev,
      [context.key]: [...(prev[context.key] || []), nextUserMessage],
    }));
    setDraft("");
    setBusyKey(context.key);
    setErrors((prev) => ({ ...prev, [context.key]: null }));

    try {
      let result;

      if(chatMode==='explain' && context.caseId) {
        const explanation=await api.explainCase(context.caseId,message,lang);
        result={reply:explanation.answer_markdown,explanation};
      } else if (context.caseId) {
        try {
          result = await api.chat(context.caseId, message, history);
        } catch (err) {
          // A case-specific discussion is available only after the clinician
          // has saved an assessment. Before that, keep the global assistant
          // usable instead of making the floating chatbot a dead control.
          if (!String(err.message).includes("Save your assessment")) throw err;
          result = await api.assistantChat([...history, nextUserMessage]);
        }
      } else {
        result = await api.assistantChat([...history, nextUserMessage]);
      }

      setConversations((prev) => ({
        ...prev,
        [context.key]: [
          ...(prev[context.key] || []),
          { role: "assistant", content: result.reply, explanation:result.explanation },
        ],
      }));
    } catch (err) {
      setErrors((prev) => ({ ...prev, [context.key]: err.message }));
    } finally {
      setBusyKey((key) => (key === context.key ? null : key));
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        className="chatbot-fab"
        aria-label="Open RetinaX AI"
        onClick={() => setOpen(true)}
        title="Ask AI assistant"
      >
        <span className="chatbot-fab-icon" aria-hidden="true">
          <MessageCircleQuestionMark className="chatbot-fab-question" />
        </span>
      </button>
    );
  }

  return (
    <section className="chatbot-popup" aria-label="RetinaX AI assistant">
      <div className="chatbot-header">
        <div>
          <div className="chatbot-title">RetinaX AI</div>
          <div className="chatbot-context">
            {context.caseId ? "Case-aware assistant" : "Application assistant"}
          </div>
        </div>
        <button
          type="button"
          className="chatbot-close"
          aria-label="Close RetinaX AI"
          onClick={() => setOpen(false)}
        >
          ×
        </button>
      </div>

      {context.caseId && canExplain && <div className="chatbot-mode"><label>Chat mode<select aria-label="Chat mode" value={chatMode} onChange={e=>setChatMode(e.target.value)}><option value="general">Existing case discussion</option><option value="explain">Explain this case</option></select></label>{chatMode==='explain' && <label>Language<select aria-label="Explanation language" value={lang} onChange={e=>setLang(e.target.value)}><option value="en">English</option><option value="vi">Tiếng Việt</option></select></label>}</div>}
      <div className="chatbot-messages" aria-live="polite">
        {messages.length === 0 && (
          <div className="chatbot-empty">
            {context.caseId
              ? "Ask about RetinaX or discuss this case after saving your assessment."
              : "Ask how to use RetinaX, its workflow, grades, statuses, or explanations."}
          </div>
        )}

        {messages.map((item, index) => (
          <div
            key={`${item.role}-${index}`}
            className={`chatbot-message ${item.role === "user" ? "is-user" : "is-assistant"}`}
          >
            <div className="chatbot-message-label">
              {item.role === "user" ? "You" : "RetinaX AI"}
            </div>
            <div>{item.content}</div>
            {item.explanation && <>
              {item.explanation.fake_model && <p><strong>Synthetic fixture · fake model</strong></p>}
              <p><strong>{item.explanation.model==='template'?'Recorded evidence summary · no image observations':item.explanation.abstained?'Abstained · evidence is insufficient':'Image-grounded explanation'}</strong></p>
              {item.explanation.claims?.map((claim,i)=>{
                const unverified=claim.status!=='supported' || claim.source==='vlm_observation';
                return <div key={i} className={`chatbot-claim ${unverified?'is-unverified':''} ${claim.status==='contradicted'?'is-contradicted':''}`}><strong>{unverified?'Unverified observation':`Supported · ${claim.source}`}{claim.status==='contradicted'?' · contradicted by recorded evidence':''}</strong><div>{claim.text}</div><div className="chatbot-evidence" aria-label="Evidence references">{claim.evidence_refs?.map(ref=><span key={ref}>{ref}</span>)}</div></div>;
              })}
              <details><summary>Explanation provenance</summary><small>{item.explanation.model} · {item.explanation.latency_ms} ms<br />Evidence digest: {item.explanation.bundle_digest}</small></details>
            </>}
          </div>
        ))}

        {busy && <div className="chatbot-thinking">RetinaX AI is thinking…</div>}
      </div>

      {error && <div className="chatbot-error">{error}</div>}

      <form className="chatbot-form" onSubmit={send}>
        <textarea
          aria-label="Chat question"
          maxLength="2000"
          className="input chatbot-input"
          value={draft}
          disabled={busy}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={context.caseId ? "Ask about this case or RetinaX…" : "Ask RetinaX AI…"}
        />
        <button className="btn" type="submit" disabled={busy || !draft.trim()}>
          {busy ? "Responding…" : "Send"}
        </button>
      </form>

      <div className="chatbot-footnote">
        Decision-support prototype. The assistant does not replace the clinician's assessment.
      </div>
    </section>
  );
}
