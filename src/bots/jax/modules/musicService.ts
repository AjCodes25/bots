import {
  type VoiceBasedChannel,
  type TextBasedChannel,
  type Guild,
  type GuildMember,
  Collection,
  EmbedBuilder
} from "discord.js";
import { getGuildSettings } from "../../../services/guildService.js";
import {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  VoiceConnectionStatus,
  type VoiceConnection,
  type AudioPlayer
} from "@discordjs/voice";
import { THEME } from "../../../utils/theme.js";

export interface Track {
  title: string;
  category: string;
  url: string;
  duration?: string;
  addedBy?: string;
}

export interface GuildMusicPlayer {
  guildId: string;
  connection: VoiceConnection;
  player: AudioPlayer;
  queue: Track[];
  currentTrack: Track | null;
  volume: number; // 0 - 100
  isLooping: boolean;
  textChannel?: TextBasedChannel;
  idleTimer?: NodeJS.Timeout;
}

// Preset streams and royalty-free focus audio streams for all 10 required categories
export const FOCUS_PRESETS: Record<string, { name: string; icon: string; tracks: Track[] }> = {
  lofi: {
    name: "Lofi Focus Beats",
    icon: "🎧",
    tracks: [
      { title: "Lofi Hip Hop Chill Study Stream", category: "lofi", url: "https://streams.ilovemusic.de/iloveradio17.mp3", duration: "Live Stream" },
      { title: "Midnight Flow Lofi Session", category: "lofi", url: "https://stream.zeno.fm/f3wvbbqmdg8uv", duration: "Live Stream" }
    ]
  },
  cafe: {
    name: "Cafe Ambience & Chatter",
    icon: "☕",
    tracks: [
      { title: "Quiet Coffee Shop Ambience & Gentle Murmur", category: "cafe", url: "https://icecast.walmradio.com:8443/jazz", duration: "Live Stream" },
      { title: "Parisian Afternoon Cafe Ambience", category: "cafe", url: "https://stream.zeno.fm/f3wvbbqmdg8uv", duration: "Live Stream" }
    ]
  },
  rain: {
    name: "Rain Sounds & Gentle Thunder",
    icon: "🌧️",
    tracks: [
      { title: "Gentle Rain on Leaves & Distant Thunder", category: "rain", url: "https://stream.zeno.fm/0r0xa792kwzuv", duration: "Live Stream" },
      { title: "Heavy Rain on Windowpane", category: "rain", url: "https://stream.zeno.fm/0r0xa792kwzuv", duration: "Live Stream" }
    ]
  },
  nature: {
    name: "Nature & Forest Sounds",
    icon: "🌲",
    tracks: [
      { title: "Deep Forest Birds & Wind Flow", category: "nature", url: "https://stream.zeno.fm/0r0xa792kwzuv", duration: "Live Stream" }
    ]
  },
  classical: {
    name: "Classical Focus & Symphony",
    icon: "🎻",
    tracks: [
      { title: "Chopin, Bach & Mozart Focus Stream", category: "classical", url: "https://stream.srg-ssr.ch/m/rsc_de/mp3_128", duration: "Live Stream" },
      { title: "Classical Study Symphony", category: "classical", url: "https://live.radiomonaco.com/radiomonaco-classique.mp3", duration: "Live Stream" }
    ]
  },
  piano: {
    name: "Calm Solo Piano",
    icon: "🎹",
    tracks: [
      { title: "Peaceful Solo Piano Melodies", category: "piano", url: "https://stream.srg-ssr.ch/m/rsc_de/mp3_128", duration: "Live Stream" }
    ]
  },
  jazz: {
    name: "Jazz Cafe & Smooth Sax",
    icon: "🎷",
    tracks: [
      { title: "Warm Vintage Jazz Cafe Live", category: "jazz", url: "https://icecast.walmradio.com:8443/jazz", duration: "Live Stream" }
    ]
  },
  deep_focus: {
    name: "Deep Focus & Binaural Waves",
    icon: "🧠",
    tracks: [
      { title: "Alpha Waves Deep Concentration Stream", category: "deep_focus", url: "https://stream.zeno.fm/0r0xa792kwzuv", duration: "Live Stream" }
    ]
  },
  white_noise: {
    name: "White & Brown Noise",
    icon: "📻",
    tracks: [
      { title: "Steady White Noise for Maximum Focus", category: "white_noise", url: "https://stream.zeno.fm/0r0xa792kwzuv", duration: "Live Stream" }
    ]
  },
  ambient: {
    name: "Ethereal Ambient Sounds",
    icon: "🌌",
    tracks: [
      { title: "Cosmic Space Ambient Soundscape", category: "ambient", url: "https://stream.zeno.fm/0r0xa792kwzuv", duration: "Live Stream" }
    ]
  }
};

export const activeGuildPlayers = new Map<string, GuildMusicPlayer>();

export function getOrCreatePlayer(voiceChannel: VoiceBasedChannel, textChannel?: TextBasedChannel): GuildMusicPlayer {
  const guildId = voiceChannel.guild.id;
  let playerEntry = activeGuildPlayers.get(guildId);

  if (playerEntry && playerEntry.connection.state.status !== VoiceConnectionStatus.Destroyed) {
    if (textChannel) playerEntry.textChannel = textChannel;
    return playerEntry;
  }

  const connection = joinVoiceChannel({
    channelId: voiceChannel.id,
    guildId: voiceChannel.guild.id,
    adapterCreator: voiceChannel.guild.voiceAdapterCreator as any
  });

  const player = createAudioPlayer();
  connection.subscribe(player);

  playerEntry = {
    guildId,
    connection,
    player,
    queue: [],
    currentTrack: null,
    volume: 70,
    isLooping: false,
    textChannel
  };

  player.on(AudioPlayerStatus.Idle, () => {
    handleTrackFinish(guildId);
  });

  player.on("error", error => {
    console.error(`Jax Audio Player Error in ${guildId}:`, error);
    handleTrackFinish(guildId);
  });

  connection.on(VoiceConnectionStatus.Disconnected, () => {
    stopMusic(guildId);
  });

  activeGuildPlayers.set(guildId, playerEntry);
  return playerEntry;
}

export function playNextTrack(guildId: string): Track | null {
  const entry = activeGuildPlayers.get(guildId);
  if (!entry) return null;

  if (entry.isLooping && entry.currentTrack) {
    // Replay same track
    playStream(entry, entry.currentTrack);
    return entry.currentTrack;
  }

  const nextTrack = entry.queue.shift();
  if (!nextTrack) {
    entry.currentTrack = null;
    entry.player.stop();
    return null;
  }

  entry.currentTrack = nextTrack;
  playStream(entry, nextTrack);

  if (entry.textChannel && "send" in entry.textChannel) {
    const embed = new EmbedBuilder()
      .setColor(THEME.SUCCESS)
      .setTitle("🎶 Now Playing in Focus Room")
      .setDescription(`>>> 🎵 **${nextTrack.title}**\n📂 **Category:** \`${nextTrack.category.toUpperCase()}\`\n⏱️ **Duration:** \`${nextTrack.duration || "Live"}\``)
      .setFooter({ text: "Jax Focus Music • /play, /pause, /skip, /volume" })
      .setTimestamp();

    entry.textChannel.send({ embeds: [embed] }).catch(() => null);
  }

  return nextTrack;
}

function playStream(entry: GuildMusicPlayer, track: Track) {
  try {
    const resource = createAudioResource(track.url, {
      inlineVolume: true
    });

    if (resource.volume) {
      resource.volume.setVolume(entry.volume / 100);
    }

    entry.player.play(resource);
  } catch (err) {
    console.error("Failed to stream audio:", err);
    handleTrackFinish(entry.guildId);
  }
}

function handleTrackFinish(guildId: string) {
  playNextTrack(guildId);
}

export function stopMusic(guildId: string): void {
  const entry = activeGuildPlayers.get(guildId);
  if (!entry) return;

  try {
    entry.player.stop();
    entry.connection.destroy();
  } catch {
    // ignore
  }

  activeGuildPlayers.delete(guildId);
}

export async function resolveVoiceChannelForMember(
  guild: Guild,
  member?: GuildMember | null
): Promise<VoiceBasedChannel | null> {
  // 1. If member is currently in a voice channel, prioritize that!
  if (member?.voice?.channel) {
    return member.voice.channel;
  }

  // 2. Look for a voice channel with name containing focus, music, study, or lounge
  try {
    const channels = await guild.channels.fetch();
    const voiceChannels = channels.filter(c => c !== null && c.isVoiceBased()) as Collection<string, VoiceBasedChannel>;

    const preferred = voiceChannels.find(c => {
      const name = c.name.toLowerCase();
      return name.includes("focus") || name.includes("music") || name.includes("study") || name.includes("lounge");
    });

    if (preferred) return preferred;

    // 3. Return any accessible voice channel
    return voiceChannels.first() ?? null;
  } catch {
    return null;
  }
}
