import Image from 'next/image';
import Link from 'next/link';
import {catalog} from '@/lib/catalog';

export function FrameworkIntro() {
  return <>
    <section className="framework-intro" aria-labelledby="framework-title">
      <div className="framework-copy">
        <p className="journal-label">OPEN SOURCE FOR HOME ASSISTANT</p>
        <h1 id="framework-title">See and control your home with <em>Home Assistant.</em></h1>
        <p className="framework-lead">Check room temperature and air quality, and control your lights from a wall tablet or phone.</p>
      </div>
      <figure className="framework-screen framework-hero-screen">
        <Image src="/previews/ramka-air-readings.webp" alt="Ramka Air view with tiles for CO₂, PM2.5, VOC and NOₓ" width={1152} height={580} preload/>
        <figcaption><Link href="/components/ramka/">Ramka wall dashboard <span aria-hidden="true">↗</span></Link><span>Screenshot with demo data</span></figcaption>
      </figure>
      <div className="framework-setup">
        <p>DomoSenso provides reusable dashboards, device integrations and setup instructions for coding agents. You choose the components and keep your home’s configuration in your own project.</p>
        <div className="journal-actions">
          <Link className="journal-primary" href="/get-started/">Create your home project <span aria-hidden="true">↗</span></Link>
          <a className="journal-link" href="#ai-workflow">See how AI helps <span aria-hidden="true">↓</span></a>
        </div>
      </div>
    </section>
    <div className="framework-facts"><span><b>{catalog.length}</b> versioned catalog entries</span><span>Home Assistant Container</span><span>Apache-2.0 · commercial use welcome</span></div>
    <section className="framework-dashboards" aria-labelledby="dashboards-title">
      <h2 id="dashboards-title">See what changed in a room.</h2>
      <div className="framework-dashboard-grid">
        <article>
          <h3>Follow CO₂ through the day</h3>
          <p>Tap a reading in Ramka. With a configured window contact, green bands show when the window was open.</p>
          <figure className="framework-screen">
            <a href="/previews/ramka-co2-window.webp"><Image src="/previews/ramka-co2-window.webp" alt="Open the full-size Ramka chart showing 24 hours of CO₂ and two window-opening periods" width={1200} height={760}/></a>
            <figcaption><Link href="/how-to/know-your-air-quality/">Set up air monitoring <span aria-hidden="true">↗</span></Link><span>Screenshot with demo data</span></figcaption>
          </figure>
        </article>
        <article className="framework-phone">
          <div>
            <h3>Check the same room on your phone</h3>
            <p>Pocket uses the readings from your Home Assistant setup. Switch between temperature, humidity and air quality.</p>
            <Link className="journal-link" href="/components/pocket/">Explore Pocket <span aria-hidden="true">↗</span></Link>
          </div>
          <figure className="framework-screen">
            <a href="/previews/pocket-air.webp"><Image src="/previews/pocket-air.webp" alt="Open the full-size Pocket Climate and air screen with living-room CO₂ and air score" width={780} height={1400}/></a>
            <figcaption>Screenshot with demo data</figcaption>
          </figure>
        </article>
      </div>
      <article className="framework-floorplan">
        <div>
          <h3>See where the Wi-Fi reaches</h3>
          <p>Floorplan puts access points and their coverage on a map of your rooms. In this example, the 5 GHz signal is stronger near the living room and office access points.</p>
          <Link className="journal-link" href="/components/floorplan/">Explore Floorplan <span aria-hidden="true">↗</span></Link>
        </div>
        <figure className="framework-screen">
          <a href="/previews/floorplan-wifi.webp"><Image src="/previews/floorplan-wifi.webp" alt="Open the full-size Floorplan map showing 5 GHz coverage across four example rooms" width={1124} height={912}/></a>
          <figcaption>Floorplan screenshot with demo data</figcaption>
        </figure>
      </article>
    </section>
    <section className="framework-workflow" id="ai-workflow" aria-labelledby="workflow-title">
      <div className="workflow-margin"><p className="journal-label">AI IN PRACTICE</p><p>You describe the setup.<br/>The agent works with the framework.</p><Link className="journal-link" href="/get-started/">Start with your agent <span aria-hidden="true">↗</span></Link></div>
      <div className="workflow-body">
        <h2 id="workflow-title">From your devices to a working plan.</h2>
        <div className="workflow-request"><span>EXAMPLE BRIEF</span><blockquote>“Help me set up Home Assistant with the devices I already have. Start with backups, then a wall tablet.”</blockquote></div>
        <ol className="workflow-sequence">
          <li><span>01</span><div><h3>Understand the home</h3><p>The agent asks about your host and goals. With the access you provide, it reads your Home Assistant devices and integrations.</p></div></li>
          <li><span>02</span><div><h3>Match the components</h3><p>It checks the catalog’s requirements, identifies missing hardware and explains what fits. You choose the scope.</p></div></li>
          <li><span>03</span><div><h3>Prepare your project</h3><p>It creates a separate home repository, starts with backup configuration, renders files and prepares a deployment plan.</p></div></li>
          <li><span>04</span><div><h3>Review, then apply</h3><p>You review the changes. Live writes need your explicit approval; configuration checks and verification support the next step.</p></div></li>
        </ol>
        <p className="workflow-caption">Illustrative workflow using the onboard-home skill. Runs in your coding agent, with your access. This website does not connect to your home.</p>
      </div>
    </section>
  </>;
}

export function OpenProject() {
  return <section className="open-project" aria-labelledby="open-project-title">
    <div className="index-heading"><div><p className="journal-label">AN OPEN FOUNDATION</p><h2 id="open-project-title">Build with it. Help it grow.</h2></div><p>For home builders, developers<br/>and professional installers.</p></div>
    <div className="project-paths">
      <article><span className="journal-label">01 / YOUR HOME</span><h3>Keep your setup yours.</h3><p>Choose components, pin their versions and keep household configuration in your own private project.</p><Link href="/get-started/" className="journal-link">Create a project ↗</Link></article>
      <article><span className="journal-label">02 / THE SHARED CODE</span><h3>Contribute what travels.</h3><p>Add device support, improve agent skills or document a test in another home. Share reusable work through pull requests.</p><Link href="/contribute/" className="journal-link">Contribution guide ↗</Link></article>
      <article><span className="journal-label">03 / PROFESSIONAL WORK</span><h3>Build services on it.</h3><p>Apache-2.0 allows commercial use. Installers can build client projects on the framework; implementation and support are separate services.</p><Link href="/professional-services/" className="journal-link">Professional services ↗</Link></article>
    </div>
    <p className="project-status">Early-stage project maintained by ZeroStoryPoints GmbH. Current field evidence comes from one personal installation; broader hardware and home coverage is work to contribute.</p>
  </section>;
}
