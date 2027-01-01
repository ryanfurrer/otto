import type { Metadata } from "next"

import { ContactEmail, Lead, LegalLink, LegalList, LegalPage, LegalSection } from "@/components/app/legal-page"
import { ANALYTICS_ENABLED } from "@/lib/analytics/config"
import { SITE } from "@/lib/site"

export const metadata: Metadata = {
  title: `Privacy Policy (${SITE.name})`,
  description: `What ${SITE.name} collects, why, who else handles it, and how to have it deleted.`,
}

const SECTIONS = [
  { id: "short-version", title: "The short version" },
  { id: "what-we-collect", title: "What Otto collects" },
  { id: "messages", title: "Messages Otto reads" },
  { id: "ai", title: "AI features" },
  { id: "how-we-use-it", title: "How we use it" },
  { id: "services", title: "Services that handle data for Otto", label: "Services" },
  { id: "how-long", title: "How long we keep it" },
  { id: "your-choices", title: "Your choices and deleting data", label: "Your choices" },
  { id: "analytics", title: "Analytics" },
  { id: "children", title: "Children" },
  { id: "changes", title: "Changes to this policy", label: "Changes" },
  { id: "contact", title: "Contact" },
]

/**
 * Otto's privacy policy. Public, and linked from the home page's footer and the bot's help. Discord's
 * app verification points to this URL, so keep the route. When what Otto stores changes (a new table in
 * packages/backend/convex/schema.ts, a new cron, a new service), update this page and its date.
 */
export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      intro={`What ${SITE.name} collects when it's in your Discord server or you use this website, why, and how to have it deleted. ${SITE.name} is run by Ryan Furrer, and keeps as little as it can.`}
      updated="January 1, 2027"
      sections={SECTIONS}
    >
      <LegalSection id="short-version" title="The short version">
        <LegalList>
          <li>
            {SITE.name} stores what its features need: who reacted to what, counts, settings, and the things you ask it
            to keep.
          </li>
          <li>
            It reads messages to count phrases, answer when you mention it, and send replies a server set up for certain
            phrases, but it doesn&apos;t keep a copy of your messages. The one exception: when someone marks an AI
            answer Not useful, Otto keeps the question and the answer for up to 30 days so it can be improved.
          </li>
          <li>
            Some features use Anthropic&apos;s Claude. When one runs, only what it needs goes to Claude. Summaries,
            AI answers and feedback write-ups from Discord are off until a server turns on AI features.
          </li>
          <li>
            We don&apos;t sell your data, show ads, or share it with anyone except the services that run {SITE.name}.
          </li>
          <li>
            Server managers can delete their server&apos;s data from the dashboard. You can ask us to delete yours.
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection id="what-we-collect" title="What Otto collects">
        <p>
          &quot;{SITE.name}&quot;, &quot;we&quot; and &quot;us&quot; mean Ryan Furrer, who runs the {SITE.name} Discord
          bot and this website. Here&apos;s what we store, by feature.
        </p>
        <LegalList>
          <li>
            <Lead>Servers.</Lead>
            The server&apos;s ID, name and icon, and its {SITE.name} settings: timezone, who can manage {SITE.name}, who
            can see leaderboards, and which features are on.
          </li>
          <li>
            <Lead>Trackers and leaderboards.</Lead>
            For each counted reaction, phrase or emoji: the message ID, the channel ID, the Discord IDs of who reacted
            and who got the point, the emoji, and when. From these we keep running totals for each leaderboard. Never
            the message text.
          </li>
          <li>
            <Lead>Soundboard trackers.</Lead>
            For each counted sound: who played it, which sound, the voice channel, and when. {SITE.name} sits in the
            voice channel muted and deafened, and doesn&apos;t record anything.
          </li>
          <li>
            <Lead>People on leaderboards.</Lead>
            Discord username, display name and avatar, so leaderboards and the audit log can show names.
          </li>
          <li>
            <Lead>Most-used reactions.</Lead>
            How many times each emoji was used in a server. Counts only, with no record of who reacted or where.
          </li>
          <li>
            <Lead>Saved messages.</Lead>
            When you react 🔖 to a message, a copy of it for your saved board: its text, author, files, embeds, the
            names it mentions, and where and when it was posted.
          </li>
          <li>
            <Lead>Reminders.</Lead>
            What you asked to be reminded about, when, where it was set, and a link to the message, if any.
          </li>
          <li>
            <Lead>Saved replies and live alerts.</Lead>
            The replies and templates managers write, the members chosen for member replies (with their names), and the
            Twitch and YouTube channels a server follows.
          </li>
          <li>
            <Lead>Audit log.</Lead>
            Changes made to {SITE.name} in each server: who made them, what changed, and when.
          </li>
          <li>
            <Lead>Your dashboard account.</Lead>
            When you sign in with Discord, your Discord ID, username, display name and avatar. Discord also shares your
            email address with the sign-in; {SITE.name} doesn&apos;t keep it. If you choose to share your server list,
            we keep the list of servers you&apos;re in and which ones you can manage, and we check your permissions in
            each server.
          </li>
          <li>
            <Lead>Your settings.</Lead>
            Your timezone (filled in from your browser the first time, until you pick one), theme, favorite servers,
            reminder settings, which notifications you also want by DM, and whether you&apos;re hidden from
            leaderboards.
          </li>
          <li>
            <Lead>Notifications.</Lead>
            What {SITE.name} told you under the bell on this website, like a channel it can&apos;t post in, which server
            it was about, and whether you read it.
          </li>
          <li>
            <Lead>Feedback.</Lead>
            When you send feedback, your note, your name and Discord ID, the server, and any message you sent as
            feedback (with a few messages before it, for context).
          </li>
          <li>
            <Lead>Ratings.</Lead>
            When you mark one of {SITE.name}&apos;s AI replies Useful or Not useful, your vote and Discord ID, so you
            can change it.
          </li>
          <li>
            <Lead>Not useful AI answers.</Lead>
            When a member marks an AI answer Not useful, the question, the answer, and which version of the AI wrote it.
            Mentions and the asker&apos;s own names are removed from both. Another person&apos;s name can stay if
            someone typed it. We don&apos;t keep who asked, who voted or the messages around it. See{" "}
            <LegalLink href="#ai">AI features</LegalLink>.
          </li>
          <li>
            <Lead>Ask Otto.</Lead>
            The conversation you have with {SITE.name} while it drafts a tracker, live alert or summary for you.
          </li>
          <li>
            <Lead>Otto staff.</Lead>
            People who help run {SITE.name} also have an email address and password for the staff area. Passwords are
            stored only as a hash.
          </li>
          <li>
            <Lead>Running records.</Lead>
            Who used an AI feature and when (for limits), how often each command is used across all servers (counts
            only, no people or servers), AI costs per server (never the text), and channels where {SITE.name}{" "}
            couldn&apos;t post.
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection id="messages" title="Messages Otto reads">
        <p>
          {SITE.name} uses Discord&apos;s Message Content and Server Members permissions. It reads messages in channels
          it can see so it can:
        </p>
        <LegalList>
          <li>Count phrases and emoji for a server&apos;s trackers.</li>
          <li>
            Answer when someone mentions it, with a saved reply, a command, or an AI answer if the server turned those
            on.
          </li>
          <li>Reply to messages with a phrase a server chose, even when nobody mentions it.</li>
          <li>Count past messages, when a manager asks a new tracker to look back through a channel&apos;s history.</li>
          <li>Summarize a channel, when someone asks or a manager scheduled it.</li>
          <li>Draft a description of how Otto should sound, when a manager asks for one.</li>
        </LegalList>
        <p>
          It reads the message, does the job, and moves on. Message text isn&apos;t stored, except for the things you
          ask {SITE.name} to keep: saved messages, reminders, feedback and Ask Otto conversations. The one other
          exception is the question and answer of an AI answer someone marks Not useful (see{" "}
          <LegalLink href="#ai">AI features</LegalLink>).
        </p>
        <p>
          It uses the member list to find members by name in the dashboard, to show the names people use in each server,
          and to keep names on saved replies up to date.
        </p>
      </LegalSection>

      <LegalSection id="ai" title="AI features">
        <p>
          {SITE.name}&apos;s AI features use Claude, made by Anthropic. Summaries, AI answers and feedback write-ups
          from Discord are off until a manager turns on AI features. That turns on all of them, and managers can turn
          each one off. When one runs, {SITE.name} sends Anthropic only what that request needs, which
          can include the server&apos;s and channel&apos;s names:
        </p>
        <LegalList>
          <li>
            <Lead>Summaries.</Lead>
            The channel&apos;s recent messages (up to 500) with their authors&apos; names. The summary is posted in
            Discord and not stored.
          </li>
          <li>
            <Lead>AI answers.</Lead>
            The question and who asked it, the message it replies to, up to two images or GIFs from those two messages
            (up to nine still pictures from each GIF), up to 10 messages from the last 30 minutes with their authors&apos; names and
            who they replied to, and what the server&apos;s trackers count. Also the server&apos;s saved replies, unless its managers turn that off, and how its managers described Otto&apos;s
            personality.
          </li>
          <li>
            <Lead>Saved replies AI adapts.</Lead>
            Only for replies a manager turns this on for. When a message has one of the reply&apos;s phrases: the
            message, up to 10 before it from the last 30 minutes, their authors&apos; names and who they replied to, the saved reply, and how the
            server&apos;s managers described Otto&apos;s personality.
          </li>
          <li>
            <Lead>Ask Otto.</Lead>
            Your messages in the conversation, the server&apos;s timezone, and the names of the server and its channels,
            roles and trackers.
          </li>
          <li>
            <Lead>AI suggestions for managers.</Lead>
            What&apos;s in the form when a manager asks for one. For a tracker, that&apos;s its name, description,
            emoji, phrases, pattern or sounds, or what they typed to build a pattern. For a saved reply, it&apos;s the
            name, phrases and reply. No members&apos; messages.
          </li>
          <li>
            <Lead>Personality drafts.</Lead>
            When a manager asks for a description of how Otto should sound: up to 500 recent messages from channels
            everyone in the server can see. Usernames, display names, links, email addresses and phone numbers are
            removed first, but a name someone typed another way can stay. The messages aren&apos;t stored.
          </li>
          <li>
            <Lead>Feedback write-ups.</Lead>
            Your feedback, the server&apos;s name, and the message you sent as feedback with a few before it, so Claude
            can write it up clearly and check whether it&apos;s already in our issue tracker. A server&apos;s managers
            can turn this off for feedback sent in Discord.
          </li>
          <li>
            <Lead>Not useful answer reviews.</Lead>
            Once a week, the questions and answers kept after someone marked an AI answer Not useful, so Claude can
            point out what they have in common.
          </li>
        </LegalList>
        <p>
          Anthropic&apos;s API terms say it doesn&apos;t train its models on this data. AI can get things wrong, so
          check anything important.
        </p>
        <p>
          When a member marks an AI answer Not useful, {SITE.name} keeps the question and the answer for up to 30 days,
          so the people who make {SITE.name} can review them and improve it. Mentions and the asker&apos;s own names are
          removed first, but another person&apos;s name can stay if someone typed it. Both are deleted as soon as
          they&apos;re reviewed, after 30 days, when the last Not useful vote is taken back, or when the server&apos;s
          data is deleted, whichever comes first. Claude&apos;s notes on what several answers have in common are deleted
          along with them. The developer may file an issue in Linear about what to fix, in their own words or
          Claude&apos;s, without copying in the question or answer. Summaries and Ask Otto drafts aren&apos;t kept this
          way. Managers can turn this off with the Rating buttons switch in a server&apos;s Settings (open a server from{" "}
          <LegalLink href="/servers">Servers</LegalLink>). With it off, nothing is kept.
        </p>
      </LegalSection>

      <LegalSection id="how-we-use-it" title="How we use it">
        <p>
          We use this data to run {SITE.name}&apos;s features, keep it working, keep costs and abuse in check with
          limits, and decide what to improve. Feedback becomes an issue in our tracker so we can act on it.
        </p>
        <p>
          We don&apos;t sell data, show ads, or use it to build profiles of people. Leaderboards and Server Hubs show
          names and counts to the people each server allows.
        </p>
      </LegalSection>

      <LegalSection id="services" title="Services that handle data for Otto">
        <p>{SITE.name} runs on these services. Each handles data only to do its part.</p>
        <LegalList>
          <li>
            <Lead>Convex.</Lead>
            The database and backend, where everything above is stored.
          </li>
          <li>
            <Lead>Vercel.</Lead>
            Hosts this website.
          </li>
          <li>
            <Lead>Railway.</Lead>
            Hosts the bot.
          </li>
          <li>
            <Lead>Discord.</Lead>
            Where {SITE.name} lives, and how you sign in. Discord&apos;s own{" "}
            <LegalLink href="https://discord.com/privacy">Privacy Policy</LegalLink> covers what Discord does.
          </li>
          <li>
            <Lead>Anthropic.</Lead>
            Runs Claude, for the AI features above.
          </li>
          {ANALYTICS_ENABLED && (
            <li>
              <Lead>PostHog.</Lead>
              Counts how the website and the bot&apos;s commands are used and collects error reports, as described under
              Analytics.
            </li>
          )}
          <li>
            <Lead>Linear.</Lead>
            Where feedback, and fixes for Not useful AI answers, are filed as issues for the people who make {SITE.name}
            .
          </li>
        </LegalList>
        <p>
          For live alerts, {SITE.name} also asks Twitch and YouTube when the channels a server follows go live. It sends
          them only those channels, never anything about you.
        </p>
      </LegalSection>

      <LegalSection id="how-long" title="How long we keep it">
        <LegalList>
          <li>Ask Otto conversations: deleted 7 days after they start.</li>
          <li>Who used an AI feature and when: deleted after 2 days.</li>
          <li>Who voted on an AI reply: forgotten 7 days after the reply was posted. The totals stay.</li>
          <li>
            The question and answer of an AI answer marked Not useful: deleted when they&apos;re reviewed, or 30 days
            after they were kept, or sooner if the vote is taken back or the server&apos;s data is deleted.
          </li>
          <li>
            Notifications: deleted 30 days after they last came up. If it&apos;s a problem that needs fixing, the 30
            days start once it&apos;s fixed.
          </li>
          <li>
            Feedback: the text is cleared once it&apos;s filed in Linear, and the rest is deleted 90 days later. The
            issue stays in Linear.
          </li>
          <li>
            Reminders: deleted once they go off or you cancel them. A private reminder&apos;s note is kept 3 days after
            it goes off, so you can open it.
          </li>
          <li>AI cost records: deleted after 90 days. Monthly totals stay, with no server on them.</li>
          <li>Channels where {SITE.name} couldn&apos;t post: forgotten a week after the last failure.</li>
          <li>Saved messages: until you remove them.</li>
          <li>
            A server&apos;s data: while {SITE.name} is in the server, and for 30 days after it&apos;s removed. If{" "}
            {SITE.name} is added back within those 30 days, the data is still there and the 30 days start over. A
            manager can delete it sooner (see below).
          </li>
          <li>Your account and settings: until you ask us to delete them.</li>
        </LegalList>
      </LegalSection>

      <LegalSection id="your-choices" title="Your choices and deleting data">
        <LegalList>
          <li>
            <Lead>Hide from leaderboards.</Lead>
            Turn on <LegalLink href="/account#leaderboards">Hide me from leaderboards</LegalLink> in Account settings to
            be left off every leaderboard in every server. Your counts keep going, and only you see them.
          </li>
          <li>
            <Lead>Saved messages and reminders.</Lead>
            Remove saves from <LegalLink href="/me/saved">your saved board</LegalLink>, or take your 🔖 reaction off in
            Discord. Cancel reminders with /remind cancel.
          </li>
          <li>
            <Lead>A server&apos;s data.</Lead>
            The server owner, or anyone with Administrator or Manage Server, can use Delete server data or Remove{" "}
            {SITE.name} on the server&apos;s Settings page. That removes its trackers, counts, live alerts, saved
            replies, scheduled summaries and audit log. They can be restored for 30 days, then they&apos;re erased for
            good. Any Not useful answers kept for review are deleted right away and can&apos;t be restored. Messages
            members saved are theirs, so they stay.
          </li>
          <li>
            <Lead>Everything about you.</Lead>
            Ask us (see <LegalLink href="#contact">Contact</LegalLink>) to delete your account, or to see or delete the
            data {SITE.name} has about you. Email <ContactEmail /> or send feedback. We&apos;ll reply within 30 days.
          </li>
          <li>
            <Lead>Turn off AI.</Lead>
            Managers can turn off summaries, AI answers and feedback write-ups in the server&apos;s Settings. The Rating
            buttons switch there also decides whether Not useful answers are kept.
          </li>
        </LegalList>
      </LegalSection>

      {/* Analytics on the website lands with PostHog (PR #55). Update this section when it does. */}
      <LegalSection id="analytics" title="Analytics">
        {ANALYTICS_ENABLED ? (
          <>
            <p>
              To see what to improve, this website counts how it&apos;s used, with PostHog set up so nobody is
              identified.
            </p>
            <LegalList>
              <li>
                <Lead>Page views.</Lead>
                Pages are counted by type, like a server&apos;s trackers page, never by which server.
              </li>
              <li>
                <Lead>Feature use.</Lead>
                When someone creates a tracker, turns a setting on or copies a Server Hub link, we count that it
                happened. Not what it was called or who did it.
              </li>
              <li>
                <Lead>Bot command totals.</Lead>
                How often each command is used. Not which server, channel or person used it.
              </li>
              <li>
                <Lead>Error reports.</Lead>
                When something breaks on the website or in the bot, we get what went wrong and where in the code. IDs,
                email addresses and quoted text are taken out before it&apos;s sent, and pages are named by type, never
                by which server.
              </li>
            </LegalList>
            <p>
              There are no cookies and nothing is stored in your browser for this. We never send names, Discord
              usernames, emails or server names, and we don&apos;t record your screen, your clicks or what you type. If
              your browser sends Do Not Track or Global Privacy Control, the website doesn&apos;t load analytics at all.
            </p>
            <p>The only cookies and browser storage it uses keep you signed in and remember choices like your theme.</p>
          </>
        ) : (
          <>
            <p>
              This website doesn&apos;t use analytics or tracking cookies today. If that changes, we&apos;ll say what we
              count here first.
            </p>
            <p>The only cookies and browser storage it uses keep you signed in and remember choices like your theme.</p>
          </>
        )}
      </LegalSection>

      <LegalSection id="children" title="Children">
        <p>
          {SITE.name} is for people old enough to use Discord where they live, and never under 13. We don&apos;t
          knowingly collect data from anyone younger. If you think we have, email <ContactEmail /> and we&apos;ll delete
          it.
        </p>
      </LegalSection>

      <LegalSection id="changes" title="Changes to this policy">
        <p>
          When {SITE.name} starts collecting something new, or uses data in a new way, we&apos;ll update this page and
          the date at the top before it does.
        </p>
      </LegalSection>

      <LegalSection id="contact" title="Contact">
        <p>
          Use /feedback in any server with {SITE.name}, or Send feedback in the dashboard&apos;s account menu. It goes
          straight to the people who make {SITE.name}. You can also email <ContactEmail />, including to ask us to
          delete your data. You can read <LegalLink href={SITE.github}>{SITE.name}&apos;s code on GitHub</LegalLink>{" "}
          too.
        </p>
        <p>
          See also the <LegalLink href="/terms">Terms of Service</LegalLink>.
        </p>
      </LegalSection>
    </LegalPage>
  )
}
