import type { Metadata } from "next"

import { ContactEmail, LegalLink, LegalList, LegalPage, LegalSection } from "@/components/app/legal-page"
import { SITE } from "@/lib/site"

export const metadata: Metadata = {
  title: `Terms of Service (${SITE.name})`,
  description: `The rules for using ${SITE.name}, the Discord bot and its website.`,
}

const SECTIONS = [
  { id: "what-otto-is", title: "What Otto is" },
  { id: "who-can-use", title: "Who can use Otto" },
  { id: "acceptable-use", title: "Acceptable use" },
  { id: "server-managers", title: "For server managers" },
  { id: "your-content", title: "Your content" },
  { id: "ai", title: "AI-generated content" },
  { id: "limits", title: "Limits" },
  { id: "as-is", title: "No warranty" },
  { id: "liability", title: "Limitation of liability", label: "Liability" },
  { id: "changes-to-otto", title: "Changing or stopping Otto", label: "Stopping Otto" },
  { id: "changes-to-terms", title: "Changes to these terms", label: "Changes" },
  { id: "governing-law", title: "Governing law" },
  { id: "contact", title: "Contact" },
]

/**
 * Otto's terms of service. Public, and linked from the home page's footer and the bot's help.
 * Discord's app verification points to this URL, so keep the route. Update the date when the text changes.
 */
export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      intro={`The rules for using ${SITE.name}, the Discord bot and this website. ${SITE.name} is run by Ryan Furrer. By adding ${SITE.name} to a server, using it in Discord, or signing in here, you agree to them, and they're an agreement between you and Ryan Furrer.`}
      updated="December 29, 2026"
      sections={SECTIONS}
    >
      <LegalSection id="what-otto-is" title="What Otto is">
        <p>
          {SITE.name} is a Discord bot with a website. It turns reactions and phrases into leaderboards, posts when
          streamers go live, saves messages, sets reminders, and can summarize and answer questions with AI. &quot;
          {SITE.name}&quot;, &quot;we&quot; and &quot;us&quot; mean Ryan Furrer, who runs the bot and this website.
        </p>
        <p>{SITE.name} isn&apos;t made by or affiliated with Discord, Twitch or YouTube. It&apos;s free to use.</p>
      </LegalSection>

      <LegalSection id="who-can-use" title="Who can use Otto">
        <p>
          You need to be old enough to use Discord where you live, and at least 13. You also need to follow
          Discord&apos;s <LegalLink href="https://discord.com/terms">Terms of Service</LegalLink> and{" "}
          <LegalLink href="https://discord.com/guidelines">Community Guidelines</LegalLink>, which apply everywhere{" "}
          {SITE.name} does.
        </p>
      </LegalSection>

      <LegalSection id="acceptable-use" title="Acceptable use">
        <p>Don&apos;t use {SITE.name} to:</p>
        <LegalList>
          <li>Harass, threaten or target anyone, including with trackers, leaderboards or saved replies.</li>
          <li>Spam, flood channels, or mass-ping people with announcements or live alerts.</li>
          <li>Post or spread anything illegal, or anything Discord doesn&apos;t allow.</li>
          <li>Collect other people&apos;s data, or get around someone&apos;s choice to hide from leaderboards.</li>
          <li>
            Overload, break, or get around the limits of {SITE.name}, its AI features or the services it runs on, or
            access parts of it you weren&apos;t given.
          </li>
          <li>Pretend to be {SITE.name}, its staff, or someone else.</li>
        </LegalList>
        <p>
          If you do, we can limit what you or your server can use, or remove {SITE.name} from the server. We&apos;ll
          also report illegal content when we have to.
        </p>
      </LegalSection>

      <LegalSection id="server-managers" title="For server managers">
        <p>
          If you add {SITE.name} to a server or manage it there, you&apos;re responsible for how it&apos;s set up: which
          trackers count, what announcements and saved replies say, who gets pinged, which channels it summarizes, and
          whether AI features are on.
        </p>
        <p>
          Let your members know {SITE.name} is there and what it does, and follow your server&apos;s own rules. You can
          delete your server&apos;s data, or remove {SITE.name}, at any time from the server&apos;s Settings page.
        </p>
      </LegalSection>

      <LegalSection id="your-content" title="Your content">
        <p>
          What you and your server write stays yours: tracker names, saved replies, templates, feedback and the messages{" "}
          {SITE.name} reads. You let us store and use it only to run {SITE.name}&apos;s features for you, as the{" "}
          <LegalLink href="/privacy">Privacy Policy</LegalLink> describes.
        </p>
        <p>Feedback and ideas you send may shape {SITE.name}. We can use them without owing you anything for them.</p>
      </LegalSection>

      <LegalSection id="ai" title="AI-generated content">
        <p>
          Summaries, AI answers, Ask Otto drafts and other AI features are written by Claude, made by Anthropic. They
          can be wrong, leave things out, or misread a conversation. Check anything important before you rely on it.
          They aren&apos;t professional advice, and they don&apos;t speak for us.
        </p>
        <p>
          Mark {SITE.name}&apos;s AI replies Useful or Not useful to tell us how they did. Ask Otto only drafts things;
          nothing is saved until you check it and save it yourself.
        </p>
      </LegalSection>

      <LegalSection id="limits" title="Limits">
        <p>
          {SITE.name} has limits, like how many trackers a server can have or how many summaries it can ask for each
          day. They keep it fast and affordable for everyone. We can change them at any time.
        </p>
      </LegalSection>

      <LegalSection id="as-is" title="No warranty">
        <p>
          {SITE.name} is provided as is and as available, without warranties of any kind, as far as the law allows. We
          don&apos;t promise it will always be up, be free of mistakes, count every reaction, or post every alert or
          reminder on time. Discord, Twitch or YouTube going down or changing can stop parts of it working.
        </p>
      </LegalSection>

      <LegalSection id="liability" title="Limitation of liability">
        <p>
          As far as the law allows, Ryan Furrer isn&apos;t liable for any indirect, incidental or consequential loss
          from using {SITE.name}, or from not being able to use it. That includes lost data, missed reminders or alerts,
          and anything an AI feature wrote. Our total liability is limited to what you paid Ryan Furrer to use{" "}
          {SITE.name} in the last 12 months.
        </p>
        <p>Some places don&apos;t allow these limits, so they may not all apply to you.</p>
      </LegalSection>

      <LegalSection id="changes-to-otto" title="Changing or stopping Otto">
        <p>
          We can add, change or remove features, or stop running {SITE.name}, at any time. If we plan to shut it down,
          we&apos;ll try to give servers notice first.
        </p>
      </LegalSection>

      <LegalSection id="changes-to-terms" title="Changes to these terms">
        <p>
          When these terms change, we&apos;ll update this page and the date at the top. If you keep using {SITE.name}{" "}
          after that, you agree to the new terms.
        </p>
      </LegalSection>

      <LegalSection id="governing-law" title="Governing law">
        <p>
          These terms are governed by the laws of the State of Texas, USA, without regard to its conflict of law rules.
          Any dispute about them or about {SITE.name} will go to the state or federal courts located in Texas, and you
          and Ryan Furrer agree to those courts.
        </p>
      </LegalSection>

      <LegalSection id="contact" title="Contact">
        <p>
          Questions about these terms? Use /feedback in any server with {SITE.name}, or Send feedback in the
          dashboard&apos;s account menu. It goes straight to the people who make {SITE.name}. You can also email{" "}
          <ContactEmail />.
        </p>
        <p>
          See also the <LegalLink href="/privacy">Privacy Policy</LegalLink>.
        </p>
      </LegalSection>
    </LegalPage>
  )
}
