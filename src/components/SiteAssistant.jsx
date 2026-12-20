import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Flame, MessageCircle, Send, Sparkles, X } from 'lucide-react';
import { flattenSiteStructure, siteStructure } from '../data/siteStructure';

const routes = flattenSiteStructure(siteStructure).filter((item) => item.path && item.path !== '/');
const learningTopics = routes.filter((item) => item.path.startsWith('/disaster-learning-modules/'));
const suggestions = ['What can I learn about fire safety?', 'Where are the rescue shelters?', 'Open preparedness assessment'];

export default function SiteAssistant() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState(false);
  const [messages, setMessages] = useState([{ from: 'model', text: 'Hi! I’m your disaster preparedness guide. Ask me about this website, any of its learning topics, or anything else.' }]);
  const messagesEnd = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();
  const current = useMemo(() => routes.find((item) => item.path.toLowerCase() === location.pathname.toLowerCase()), [location.pathname]);

  useEffect(() => {
    messagesEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, pending]);

  const submit = async (suggestion) => {
    const question = (suggestion ?? input).trim();
    if (!question || pending) return;

    const nextMessages = [...messages, { from: 'user', text: question }];
    setMessages(nextMessages);
    setInput('');
    setPending(true);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextMessages.filter((message) => message.from === 'user' || message.from === 'model').slice(-20).map(({ from, text }) => ({ role: from, text })),
          currentPath: location.pathname,
          routes: routes.map(({ title, path, description }) => ({ title, path, description })),
          learningTopics: learningTopics.map(({ title, path, description }) => ({ title, path, description }))
        })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'The assistant could not respond. Please try again.');
      const route = routes.find((item) => item.path === data.navigateTo);
      const reply = { from: 'model', text: data.reply || 'I’m sorry, I couldn’t produce a response just now.', ...(route ? { route } : {}) };
      setMessages([...nextMessages, reply]);
      if (route) {
        navigate(data.navigateTo);
      }
    } catch (error) {
      const message = error instanceof TypeError
        ? 'I can’t reach the chat API at /api/chat. If you just added the key, restart the development server. On a deployed site, the hosting service must run the /api/chat server function too.'
        : error.message || 'I couldn’t connect to Gemini. Please try again.';
      setMessages((items) => [...items, { from: 'model', text: message }]);
    } finally {
      setPending(false);
    }
  };

  return <>
    {open && <section className="site-assistant-panel" aria-label="Disaster preparedness assistant">
      <header className="site-assistant-header"><div className="site-assistant-mark"><Flame size={20} /></div><div><strong>Disaster Guide</strong><span>Gemini AI · Ready to help</span></div><button className="site-assistant-close" onClick={() => setOpen(false)} aria-label="Close assistant"><X size={19} /></button></header>
      <div className="site-assistant-context"><Sparkles size={14} /> {current ? `You’re viewing ${current.title}` : 'Ask about the website or anything else'}</div>
      <div className="site-assistant-messages" aria-live="polite">
        {messages.map((message, index) => <div className={`site-assistant-row ${message.from === 'user' ? 'you' : 'agent'}`} key={index}><div className="site-assistant-bubble">{message.text}{message.route && <button className="site-assistant-link" onClick={() => { navigate(message.route.path); setOpen(false); }}>{message.route.title}<ArrowRight size={14} /></button>}</div></div>)}
        {pending && <div className="site-assistant-row agent"><div className="site-assistant-bubble site-assistant-typing">Thinking…</div></div>}
        {messages.length === 1 && <div className="site-assistant-suggestions">{suggestions.map((label) => <button key={label} onClick={() => submit(label)}>{label}</button>)}</div>}
        <div ref={messagesEnd} />
      </div>
      <form className="site-assistant-compose" onSubmit={(event) => { event.preventDefault(); submit(); }}><input aria-label="Ask the assistant" value={input} onChange={(event) => setInput(event.target.value)} placeholder="Message the assistant…" disabled={pending} /><button aria-label="Send message" type="submit" disabled={pending || !input.trim()}><Send size={17} /></button></form>
    </section>}
    <button className={`site-assistant-launcher ${open ? 'is-open' : ''}`} aria-label={open ? 'Close disaster guide' : 'Open disaster guide'} onClick={() => setOpen((value) => !value)}>{open ? <X size={23} /> : <><Flame size={22} /><MessageCircle className="site-assistant-chat-mark" size={14} /></>}</button>
  </>;
}
