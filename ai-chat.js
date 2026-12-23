(function(){
  const css = `
  #skd-ai-launch{position:fixed;right:18px;bottom:max(22px,env(safe-area-inset-bottom));z-index:9998;display:flex;align-items:center;gap:10px;border:3px solid #fff;border-radius:999px;background:#12366a;color:#fff;padding:13px 20px;min-height:62px;font:800 16px Arial,sans-serif;box-shadow:0 8px 28px #12366a66,0 0 0 4px #d8a52b;cursor:pointer;animation:skdAiPulse 2.4s infinite}
  #skd-ai-launch .skd-ai-star{display:grid;place-items:center;width:34px;height:34px;border-radius:50%;background:#f4bd3c;color:#12366a;font-size:22px}
  #skd-ai-launch:focus-visible,#skd-ai-panel button:focus-visible,#skd-ai-input:focus-visible{outline:3px solid #e2a927;outline-offset:3px}
  @keyframes skdAiPulse{0%,100%{box-shadow:0 8px 28px #12366a66,0 0 0 4px #d8a52b}50%{box-shadow:0 8px 32px #12366a88,0 0 0 7px #d8a52b66}}
  #skd-ai-panel{position:fixed;right:16px;bottom:100px;width:min(410px,calc(100vw - 24px));height:min(650px,calc(100dvh - 130px));z-index:9999;background:#fff;border:1px solid #dce5f0;border-radius:18px;box-shadow:0 16px 48px #10284b44;display:none;overflow:hidden;font:14px Arial,sans-serif;color:#17243a}
  #skd-ai-panel.open{display:flex;flex-direction:column}
  #skd-ai-head{background:#12366a;color:white;padding:14px 16px;display:flex;justify-content:space-between;align-items:center;flex-shrink:0}
  #skd-ai-head small{display:block;color:#dce8f8;margin-top:3px}
  #skd-ai-close{background:transparent;color:#fff;border:0;font-size:27px;cursor:pointer}
  #skd-ai-messages{padding:12px;overflow:auto;flex:1;background:#f5f8fc}
  #skd-ai-messages .msg{white-space:pre-wrap;line-height:1.55;padding:10px 12px;border-radius:12px;margin:8px 0;max-width:94%}
  #skd-ai-messages .bot{background:#fff;border:1px solid #e1e8f2}
  #skd-ai-messages .user{background:#e5efff;margin-left:auto}
  #skd-ai-messages .src{font-size:11px;color:#64748b;margin:3px 0 8px}
  #skd-ai-faq{background:#fff;border:1px solid #dce5f0;border-radius:12px;padding:10px;margin:10px 0}
  #skd-ai-faq strong{display:block;color:#12366a;margin:0 0 8px;font-size:13px}
  #skd-ai-faq .faq-list{display:grid;grid-template-columns:1fr;gap:6px}
  #skd-ai-faq button{border:1px solid #dce5f0;background:#f7faff;color:#12366a;border-radius:8px;padding:8px 10px;text-align:left;font:600 12px Arial,sans-serif;cursor:pointer}
  #skd-ai-faq button:active{background:#e8f0fb}
  #skd-ai-voice-status{padding:0 12px 7px;color:#52647a;font-size:11px;min-height:14px}
  #skd-ai-form{display:flex;gap:6px;padding:10px;border-top:1px solid #e1e8f2;flex-shrink:0}
  #skd-ai-input{flex:1;min-width:0;border:1px solid #cbd6e5;border-radius:9px;padding:11px;font:14px Arial,sans-serif}
  #skd-ai-mic{border:1px solid #12366a;border-radius:9px;background:#fff;color:#12366a;padding:0 12px;font-size:19px;cursor:pointer}
  #skd-ai-mic.listening{background:#fff0f0;color:#b42318;border-color:#b42318}
  #skd-ai-send{border:0;border-radius:9px;background:#12366a;color:#fff;padding:0 13px;font-weight:bold;cursor:pointer}
  #skd-ai-send:disabled{opacity:.55}
  #skd-ai-disclaimer{padding:0 12px 8px;color:#64748b;font-size:11px;flex-shrink:0}
  @media(max-width:480px){#skd-ai-launch{right:12px;bottom:max(18px,env(safe-area-inset-bottom));min-height:58px;padding:10px 15px;font-size:14px}#skd-ai-panel{right:8px;bottom:88px;width:calc(100vw - 16px);height:min(650px,calc(100dvh - 108px))}#skd-ai-form{gap:5px}#skd-ai-mic{padding:0 10px}}
  `;
  const st=document.createElement("style");st.textContent=css;document.head.appendChild(st);

  const launcher=document.createElement("button");
  launcher.id="skd-ai-launch";launcher.type="button";launcher.setAttribute("aria-label","स्कूल AI से प्रश्न पूछें");
  launcher.innerHTML='<span class="skd-ai-star" aria-hidden="true">✦</span><span>स्कूल AI से पूछें</span>';

  const panel=document.createElement("section");
  panel.id="skd-ai-panel";panel.setAttribute("aria-label","School AI Assistant");
  panel.innerHTML=`
    <header id="skd-ai-head"><div><b>S. K. D. Academy AI</b><small>24×7 पढ़ाई में सहायता · प्रवेश · फीस</small></div><button id="skd-ai-close" type="button" aria-label="बंद करें">×</button></header>
    <div id="skd-ai-messages" aria-live="polite">
      <div class="msg bot">नमस्ते विद्यार्थी! मैं आपका 24×7 AI Study Tutor हूँ। गणित, विज्ञान, अंग्रेज़ी, हिंदी और अन्य विषयों के प्रश्न पूछें। अपना कक्षा और विषय बताएं; मैं आसान भाषा में चरण-दर-चरण समझाऊँगा।</div>
      <div id="skd-ai-faq"><strong>अक्सर पूछे जाने वाले प्रश्न (FAQ)</strong><div class="faq-list"></div></div>
    </div>
    <div id="skd-ai-voice-status" aria-live="polite">माइक दबाकर हिंदी में अपना प्रश्न बोलें।</div>
    <div id="skd-ai-disclaimer">AI उत्तरों की पुष्टि आवश्यक होने पर विद्यालय कार्यालय से करें।</div>
    <form id="skd-ai-form"><input id="skd-ai-input" maxlength="1200" placeholder="अपना पढ़ाई का प्रश्न लिखें…" autocomplete="off" required><button id="skd-ai-mic" type="button" aria-label="बोलकर प्रश्न पूछें" title="बोलकर प्रश्न पूछें">🎙️</button><button id="skd-ai-send" type="submit">भेजें</button></form>`;
  document.body.append(launcher,panel);

  const messages=panel.querySelector("#skd-ai-messages");
  const form=panel.querySelector("#skd-ai-form");
  const input=panel.querySelector("#skd-ai-input");
  const send=panel.querySelector("#skd-ai-send");
  const mic=panel.querySelector("#skd-ai-mic");
  const voiceStatus=panel.querySelector("#skd-ai-voice-status");
  const faqList=panel.querySelector(".faq-list");
  const faqs=[
    "कक्षा 5 गणित: भिन्न क्या होते हैं? उदाहरण सहित समझाइए।",
    "कक्षा 8 विज्ञान: प्रकाश संश्लेषण क्या है?",
    "कक्षा 9 अंग्रेज़ी: Tenses आसान तरीके से समझाइए।",
    "कक्षा 7 गणित का यह सवाल चरण-दर-चरण हल करें: 3/4 + 2/5",
    "विद्यालय में प्रवेश कैसे लें?",
    "प्रवेश के समय कौन-कौन से दस्तावेज चाहिए?",
    "सत्र 2027–28 की फीस कितनी है?",
    "मासिक फीस और परीक्षा शुल्क कितना है?",
    "विद्यालय में कौन-कौन सी कक्षाएँ हैं?",
    "विद्यालय का पता कहाँ है?",
    "विद्यालय की बस किन गाँवों में जाती है और किराया कितना है?",
    "Parent Portal में Progress Report कैसे देखें?",
    "विद्यालय से संपर्क कैसे करें?",
    "विद्यालय में प्रवेश के लिए आवेदन कैसे करें?"
  ];

  function bubble(text,cls){const d=document.createElement("div");d.className="msg "+cls;d.textContent=text;messages.append(d);messages.scrollTop=messages.scrollHeight;return d;}
  async function ask(question){
    const q=String(question||"").trim();if(!q)return;
    input.value="";bubble(q,"user");
    const pending=bubble("उत्तर खोज रहा हूँ…","bot");send.disabled=true;
    try{
      const response=await fetch("/api/ai-chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({question:q,mode:"public"})});
      const data=await response.json();
      pending.textContent=data.answer||data.error||"अभी उत्तर उपलब्ध नहीं है।";
      if(data.sources?.length){const src=document.createElement("div");src.className="src";src.textContent="स्रोत: "+data.sources.join(" · ");messages.append(src);}
    }catch{pending.textContent="कनेक्शन में समस्या है। कृपया दोबारा प्रयास करें।";}
    finally{send.disabled=false;messages.scrollTop=messages.scrollHeight;}
  }

  faqs.forEach(question=>{
    const button=document.createElement("button");button.type="button";button.textContent=question;
    button.addEventListener("click",()=>ask(question));faqList.append(button);
  });

  launcher.addEventListener("click",()=>{panel.classList.add("open");launcher.setAttribute("aria-expanded","true");});
  panel.querySelector("#skd-ai-close").addEventListener("click",()=>{panel.classList.remove("open");launcher.setAttribute("aria-expanded","false");launcher.focus();});
  form.addEventListener("submit",e=>{e.preventDefault();ask(input.value);});

  const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(SpeechRecognition){
    const recognition=new SpeechRecognition();recognition.lang="hi-IN";recognition.continuous=false;recognition.interimResults=true;
    let listening=false;
    mic.addEventListener("click",()=>{
      if(listening){recognition.stop();return;}
      try{recognition.start();}catch{voiceStatus.textContent="माइक शुरू नहीं हो पाया। कृपया दोबारा दबाएँ।";}
    });
    recognition.onstart=()=>{listening=true;mic.classList.add("listening");mic.textContent="⏹";voiceStatus.textContent="सुन रहा हूँ… अब अपना प्रश्न बोलिए।";};
    recognition.onresult=e=>{let transcript="";for(let i=e.resultIndex;i<e.results.length;i++)transcript+=e.results[i][0].transcript;input.value=transcript;};
    recognition.onerror=e=>{voiceStatus.textContent=e.error==="not-allowed"?"माइक की अनुमति दें, फिर दोबारा प्रयास करें।":"आवाज़ स्पष्ट नहीं मिली। कृपया फिर बोलें या लिखें।";};
    recognition.onend=()=>{listening=false;mic.classList.remove("listening");mic.textContent="🎙️";if(input.value.trim())voiceStatus.textContent="आपका प्रश्न लिख दिया गया है। भेजें दबाकर पूछें।";else voiceStatus.textContent="माइक दबाकर हिंदी में अपना प्रश्न बोलें।";};
  }else{
    mic.addEventListener("click",()=>{voiceStatus.textContent="इस ब्राउज़र में voice input उपलब्ध नहीं है। Chrome में माइक अनुमति देकर प्रयास करें या प्रश्न लिखें।";});
  }
})();