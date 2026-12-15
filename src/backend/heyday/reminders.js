// Weekly prompt e-mails. Runs every hour (see backend/jobs.config) and e-mails each
// family whose chosen day and hour has arrived in their own time zone.
import wixData from 'wix-data';
import { triggeredEmails } from 'wix-crm-backend';
import { COLLECTIONS, SETTING_KEYS } from './config';
import { getSettings, listReleasedPrompts, pickPromptOfWeek, weekNumberFor, localDateIn } from './core';

const OPTS = { suppressAuth: true };
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function localDayAndHour(timeZone) {
    try {
        const parts = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
        const weekday = parts.find(p => p.type === 'weekday').value;
        const hour = parseInt(parts.find(p => p.type === 'hour').value, 10);
        return { day: DAYS.indexOf(weekday), hour };
    } catch (e) {
        const now = new Date();
        return { day: now.getUTCDay(), hour: now.getUTCHours() };
    }
}

export async function sendWeeklyReminders() {
    const settings = await getSettings();
    const emailId = settings[SETTING_KEYS.EMAIL_ID_WEEKLY_PROMPT];
    if (!emailId) {
        console.warn('Heyday reminders: EMAIL_ID_WEEKLY_PROMPT is not set, nothing sent.');
        return;
    }
    const allPrompts = await listReleasedPrompts(52);
    let res = await wixData.query(COLLECTIONS.FAMILIES).eq('emailReminders', true).isNotEmpty('memberId').limit(500).find(OPTS);
    let sent = 0;
    for (;;) {
        for (const family of res.items) {
            const tz = family.timezone || 'Pacific/Auckland';
            const { day, hour } = localDayAndHour(tz);
            const wantDay = family.reminderDay === undefined ? 1 : Number(family.reminderDay);
            const wantHour = parseInt(String(family.reminderTime || '09:00').slice(0, 2), 10);
            const today = localDateIn(tz);
            if (day !== wantDay || hour !== wantHour || family.lastReminderDate === today) continue;

            const week = weekNumberFor(today, settings[SETTING_KEYS.WEEK1_START]);
            const released = allPrompts.filter(p => p.week === null || p.week <= Math.max(week, 0));
            const prompt = pickPromptOfWeek(released, week);
            if (!prompt) continue;
            try {
                await triggeredEmails.emailMember(emailId, family.memberId, {
                    variables: {
                        familyName: family.familyName || '',
                        weekNumber: String(week),
                        promptTitle: prompt.title,
                        promptActivity: prompt.activity,
                        reminderLine: prompt.reminderLine || prompt.title,
                        portalUrl: settings[SETTING_KEYS.PORTAL_URL] || ''
                    }
                });
                family.lastReminderDate = today;
                await wixData.update(COLLECTIONS.FAMILIES, family, OPTS);
                sent += 1;
            } catch (e) {
                console.error('Heyday reminders: could not e-mail family ' + family.familyCode, e);
            }
        }
        if (!res.hasNext()) break;
        res = await res.next();
    }
    console.log('Heyday reminders sent: ' + sent);
}
