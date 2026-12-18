import type { Metadata } from 'next';
import Link from 'next/link';
import TipLink from '@/components/TipLink';
import CopyButton from './CopyButton';

export const metadata: Metadata = {
  title: 'Add bin days to your AI assistant',
  description: 'Connect Claude, ChatGPT or another assistant to UK bin collection days.',
};

const MCP_URL = 'https://bins.domcushnan.com/api/mcp';
const CLI = `claude mcp add --transport http uk-bin-days ${MCP_URL}`;
const JSON_CONFIG = JSON.stringify({ mcpServers: { 'uk-bin-days': { url: MCP_URL } } }, null, 2);

export default function McpPage() {
  return (
    <div className="k-page">
      <header className="k-hero k-hero--plain">
        <div className="k-hero-inner">
          <p className="k-eyebrow"><span className="k-eyebrow-dot" aria-hidden /> Add to my agent</p>
          <h1 className="k-title">Ask your assistant <em>which bin goes out</em></h1>
          <p className="k-lede">
            Connect Claude, ChatGPT or any assistant that takes MCP connectors. Then just ask
            &ldquo;when are my bins?&rdquo;
          </p>
        </div>
      </header>

      <main className="k-main k-doc">
        <section className="k-card k-doc-card">
          <h2 className="k-section-title">Connector address</h2>
          <div className="k-code-row">
            <code className="k-code">{MCP_URL}</code>
            <CopyButton text={MCP_URL} />
          </div>
          <p>Free to use. No sign-in or API key needed.</p>
        </section>

        <section className="k-card k-doc-card">
          <h2 className="k-section-title">Set it up</h2>
          <h3>Claude (web, desktop or mobile)</h3>
          <ol>
            <li>Open <strong>Settings</strong>, then <strong>Connectors</strong>.</li>
            <li>Choose <strong>Add custom connector</strong>.</li>
            <li>Name it &ldquo;UK bin days&rdquo; and paste the address above.</li>
          </ol>
          <h3>Claude Code</h3>
          <div className="k-code-row">
            <code className="k-code">{CLI}</code>
            <CopyButton text={CLI} />
          </div>
          <h3>ChatGPT and other assistants</h3>
          <p>
            Look for custom connectors or MCP servers in the assistant&rsquo;s settings and add
            the address above. Some apps call this developer mode. Apps that use a config file
            take this:
          </p>
          <pre className="k-code k-code-block">{JSON_CONFIG}</pre>
        </section>

        <section className="k-card k-doc-card">
          <h2 className="k-section-title">What it can do</h2>
          <ul>
            <li><strong>find_address</strong> lists the addresses at a postcode and names the council.</li>
            <li><strong>get_collections</strong> gives the next collection days for one address.</li>
          </ul>
          <p>
            Your assistant only checks when you ask, so it won&rsquo;t remind you by itself.
            Some assistants can run a scheduled task, such as every Sunday evening.
          </p>
          <p>
            Postcodes you look up are not stored with anything that identifies you.
            See <Link href="/privacy" className="k-link">privacy</Link>.
          </p>
        </section>
      </main>

      <footer className="k-footer">
        <span>Sponsored by Dom · dates may include estimates. Check the source shown.</span>
        <TipLink />
        <Link href="/" className="k-link">← Look up your bins</Link>
      </footer>
    </div>
  );
}
