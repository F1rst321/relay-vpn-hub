// Keep service scope narrow: never bypass all of Google or an entire web browser.
const YOUTUBE_DOMAINS=['youtube.com','youtu.be','youtube-nocookie.com','googlevideo.com','ytimg.com','yt3.ggpht.com','youtubei.googleapis.com','youtube.googleapis.com'];
const DISCORD_DOMAINS=['discord.com','discord.gg','discordapp.com','discordapp.net','discord.media','discordcdn.com','discordstatus.com','discordactivities.com','discordsays.com'];
const SERVICE_DOMAINS=[...YOUTUBE_DOMAINS,...DISCORD_DOMAINS];
const DISCORD_PROCESSES=['Discord.exe','DiscordPTB.exe','DiscordCanary.exe','DiscordDevelopment.exe'];
module.exports={YOUTUBE_DOMAINS,DISCORD_DOMAINS,SERVICE_DOMAINS,DISCORD_PROCESSES};
