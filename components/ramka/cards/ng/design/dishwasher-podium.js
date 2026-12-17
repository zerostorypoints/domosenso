// Medal surfaces sit on a dark illustrated sky in both themes.
export const podiumStyles = `
  .panel:has(.podium-sky) { padding:0; background:none; border:0; grid-template-columns:minmax(0,1fr); }
  .podium-sky { position:relative; display:grid; isolation:isolate; overflow:hidden;
    grid-template-columns:minmax(0,1fr); background:#0b1126; color:white; border-radius:20px; }
  .podium-sky canvas { position:absolute; inset:0; width:100%; height:100%; z-index:-1; }
  .podium-sky h3 { padding:18px 12px 0; font-size:clamp(19px,3.65vw,38px); text-wrap:balance;
    overflow-wrap:anywhere; text-align:center; letter-spacing:-.035em; line-height:1.15; }
  .podium-air { height:clamp(140px,27dvh,240px); }
  .podium-sky .steps { display:flex; align-items:flex-end; justify-content:center; padding:0 5%;
    gap:1%; list-style:none; text-align:center; }
  .steps .step { position:relative; flex:1 1 0; max-width:34%; min-width:0; padding:22px 4px 8px;
    background:linear-gradient(#3a4968,#1a2237); --metal:#bac8de; border-top:3px solid var(--metal);
    border-radius:14px 14px 0 0; }
  .steps [data-rank="3"] { --metal:#f2b188; background:linear-gradient(#593e3d,#241e2f); }
  .steps [data-rank="2"] { order:-1; padding-bottom:22px; }
  .steps [data-rank="1"] { --metal:#ffda83; background:linear-gradient(#674c23,#261f24); padding-bottom:32px; }
  .steps.shared { gap:0; align-items:stretch; }
  .shared .step { max-width:42%; border-radius:0; padding-bottom:18px; }
  .steps.many { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(120px,100%),1fr)); gap:20px 0; }
  .podium-sky .many .step { width:100%; max-width:none; }
  .shared .step:first-child { border-top-left-radius:14px; }
  .shared .step:last-child { border-top-right-radius:14px; }
  .shared .step + .step::before { content:""; position:absolute; left:0; top:18%; bottom:12%;
    width:1px; background:#ffdd9950; }
  .step .medal { position:absolute; top:-2px; left:50%; transform:translate(-50%,-50%);
    border-radius:50%; display:grid; place-items:center; width:clamp(31px,5vw,45px); aspect-ratio:1;
    color:#33271a; background:linear-gradient(145deg,#fff,var(--metal) 72%);
    box-shadow:0 2px 10px #0004,inset 0 0 0 2px #fff6; font-size:clamp(16px,2.4vw,24px); font-weight:750; }
  .step .podium-person { font-size:clamp(16px,3vw,30px); line-height:1.18; }
  .step .score { font-size:clamp(25px,4vw,40px); }
  .step[data-rank="1"] .score { color:#ffe29c; font-size:clamp(30px,5vw,52px); }
  .step .muted { color:#f2ece4; font-size:clamp(12px,1.45vw,15px); overflow-wrap:anywhere; }
  .race .also { display:flex; flex-wrap:wrap; justify-content:center; gap:10px 5%; padding:0; list-style:none; }
  .also li { text-align:center; overflow-wrap:anywhere; min-width:0; }
  .also .row { justify-content:center; font-size:clamp(16px,2vw,21px); }
  .also .muted { font-size:14px; }
  .also .position { margin-right:.4em; font-weight:400; color:var(--muted); }
  @media(max-width:600px) {
    .podium-sky .steps { padding-inline:2%; }
    .shared .step { max-width:50%; }
    .step .muted span { display:block; }
  }
`;
