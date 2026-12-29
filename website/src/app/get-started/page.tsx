import Link from 'next/link';
import {PageIntro,Code,Arrow} from '@/components/site';
import {installCommands,starterPrompt,noHomeAssistant} from '@/lib/install';
import {metadata as meta} from '@/lib/seo';

export const metadata = meta('Get started','/get-started/',undefined,{markdown:true});

export default function Page() {
  return <div className="page">
    <PageIntro label="01 / GET STARTED" title="One home. Your own project.">
      <p>Give your coding agent a framework to work with. It helps you choose components, prepare configuration and inspect a deployment plan for your Home Assistant setup.</p>
    </PageIntro>
    <div className="guide-layout">
      <aside className="guide-aside">
        <p className="eyebrow">BEFORE YOU START</p>
        <dl><dt>Local tools</dt><dd>Git, Python 3, uv and Claude Code or Codex</dd><dt>First visit</dt><dd>Choose a demo, an existing home or a new installation</dd><dt>Returning</dt><dd>Open your private home project and describe your goal</dd></dl>
        <p className="note">You can start offline. Host access depends on the selected installation. GitHub hosting is optional.</p>
        <Link className="text-link" href="/docs/compatibility/">Ownership & contracts ↗</Link>
      </aside>
      <div className="guide-content">
        <section><span className="step-number">01 / PREPARE</span><h2>Open the framework with your agent.</h2>
          <p>For a first visit, clone the catalog with its tags. The launcher prepares a separate Git worktree. Review project permissions when prompted.</p>
          <Code>{installCommands}</Code>
          <p>In Claude Code, run <code>/onboard-home</code>. For Codex, replace <code>claude</code> with <code>codex</code> in the last command. Try the prompt below.</p>
          <div className="starter-prompt"><p className="eyebrow">PASTE INTO YOUR CODING AGENT</p>
            <blockquote aria-label="Starter prompt">{starterPrompt}</blockquote>
            <p>The conversation happens in your agent. There is no AI chat or connection to your installation on this website.</p>
          </div>
        </section>
        <section aria-labelledby="no-ha"><h2 id="no-ha">No Home Assistant yet?</h2>
          {noHomeAssistant.map(p=><p key={p}>{p}</p>)}
        </section>
        <section><span className="step-number">02 / DISCOVER</span><h2>Work from the devices you have.</h2>
          <p>The skill asks about your host and priorities. With the access you provide, it reads your Home Assistant devices and discovered integrations, then compares them with the catalog’s requirements.</p>
          <p>You get a proposal: components that fit, hardware that is missing and setup steps you need to complete. You choose which components belong in your project.</p>
          <div className="note"><strong>Keep credentials outside your project.</strong><p>If a live scan needs a token, create it yourself and store it in a file outside every repository, with restrictive file permissions. Give the agent the file path. Keep the token out of chats and issues.</p></div>
        </section>
        <section><span className="step-number">03 / CONFIGURE</span><h2>Start or resume your home.</h2>
          <p>The agent checks your existing configuration and keeps local changes. For a new home it creates a private project with instructions for both agents.</p>
          <p>Already running Home Assistant? A local copy can show your dashboards and sensor connections without changing the installation. Ask for a preview before deciding what to add.</p>
        </section>
        <section><span className="step-number">04 / REVIEW</span><h2>You decide when the plan becomes a change.</h2>
          <p>Onboarding stops at the deployment plan. Review file changes, integration requirements and the restart before authorizing any live writes. When you proceed, compare the result with a baseline snapshot and check the first scheduled action.</p>
          <p>Your configuration stays in your project. Shared components have pinned versions; your local extensions remain yours to maintain.</p>
          <Link className="button" href="/docs/getting-started/">Read the full guide <Arrow/></Link>
        </section>
      </div>
    </div>
  </div>;
}
