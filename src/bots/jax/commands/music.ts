import {
  SlashCommandBuilder,
  EmbedBuilder,
  type ChatInputCommandInteraction,
  type GuildMember
} from "discord.js";
import type { BotCommand } from "../../../types/command.js";
import {
  getOrCreatePlayer,
  playNextTrack,
  stopMusic,
  activeGuildPlayers,
  FOCUS_PRESETS,
  resolveVoiceChannelForMember
} from "../modules/musicService.js";
import { THEME } from "../../../utils/theme.js";
import { buildJaxDashboard } from "../../../ui/dashboards/jaxDashboard.js";

export const musicCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("music")
    .setDescription("Jax Focus & Ambience Music Station")
    .addSubcommand(sub =>
      sub
        .setName("menu")
        .setDescription("Open the interactive Jax Focus & Ambience Music Station")
    )
    .addSubcommand(sub =>
      sub
        .setName("play")
        .setDescription("Play focus ambience or music in your voice channel")
        .addStringOption(opt =>
          opt
            .setName("category")
            .setDescription("Focus audio category")
            .addChoices(
              { name: "🎧 Lofi Focus Beats", value: "lofi" },
              { name: "☕ Cafe Ambience", value: "cafe" },
              { name: "🌧️ Rain Sounds", value: "rain" },
              { name: "🌲 Nature & Forest", value: "nature" },
              { name: "🎻 Classical Symphony", value: "classical" },
              { name: "🎹 Solo Piano", value: "piano" },
              { name: "🎷 Jazz Cafe", value: "jazz" },
              { name: "🧠 Deep Focus Waves", value: "deep_focus" },
              { name: "📻 White & Brown Noise", value: "white_noise" },
              { name: "🌌 Ethereal Ambient", value: "ambient" }
            )
            .setRequired(true)
        )
    )
    .addSubcommand(sub =>
      sub.setName("pause").setDescription("Pause current track playback")
    )
    .addSubcommand(sub =>
      sub.setName("resume").setDescription("Resume audio playback")
    )
    .addSubcommand(sub =>
      sub.setName("skip").setDescription("Skip to next track in queue")
    )
    .addSubcommand(sub =>
      sub.setName("stop").setDescription("Stop music and disconnect Jax from voice")
    )
    .addSubcommand(sub =>
      sub.setName("nowplaying").setDescription("Display current playing track")
    )
    .addSubcommand(sub =>
      sub.setName("queue").setDescription("View upcoming focus audio queue")
    )
    .addSubcommand(sub =>
      sub
        .setName("volume")
        .setDescription("Set playback volume (1 - 100)")
        .addIntegerOption(opt =>
          opt.setName("percent").setDescription("Volume percentage (1-100)").setMinValue(1).setMaxValue(100).setRequired(true)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName("repeat")
        .setDescription("Toggle repeat for the current track")
        .addBooleanOption(opt =>
          opt.setName("enabled").setDescription("Enable or disable loop").setRequired(true)
        )
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const subcommand = interaction.options.getSubcommand();
    const member = interaction.member as GuildMember;
    const voiceChannel = member?.voice?.channel;
    const guildId = interaction.guildId!;

    if (subcommand === "menu") {
      const { embed, components } = buildJaxDashboard(guildId);
      await interaction.reply({
        embeds: [embed],
        components,
        ephemeral: true
      });
      return;
    }

    if (subcommand === "play") {
      const voiceChannel = await resolveVoiceChannelForMember(interaction.guild!, member);

      if (!voiceChannel) {
        await interaction.reply({
          content: "⚠️ No voice channel found on this server! Please create or join a voice channel (e.g. `#focus-with-music`) so Jax can play audio.",
          ephemeral: true
        });
        return;
      }

      const category = interaction.options.getString("category", true);
      const preset = FOCUS_PRESETS[category];

      if (!preset || preset.tracks.length === 0) {
        await interaction.reply({ content: "⚠️ Selected focus category is not available.", ephemeral: true });
        return;
      }

      const player = getOrCreatePlayer(voiceChannel, interaction.channel ?? undefined);

      // Enqueue preset tracks
      for (const track of preset.tracks) {
        player.queue.push({ ...track, addedBy: member.id });
      }

      if (!player.currentTrack) {
        playNextTrack(guildId);
      }

      const isAutoJoined = !member?.voice?.channel;
      const embed = new EmbedBuilder()
        .setColor(THEME.SUCCESS)
        .setTitle(`${preset.icon} Started ${preset.name}`)
        .setDescription(
          `>>> 🎶 Connected to **<#${voiceChannel.id}>**!\n` +
          `Playing curated **${preset.name}** streams for deep work and concentration.\n\n` +
          (isAutoJoined
            ? `👉 **Jax joined <#${voiceChannel.id}>. Hop into the voice channel to listen along!**`
            : `🎧 Streaming directly into your voice channel!`)
        )
        .setFooter({ text: "Jax Music Engine • /music pause, skip, volume" })
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });
      return;
    }

    const player = activeGuildPlayers.get(guildId);

    if (subcommand === "pause") {
      if (!player || !player.currentTrack) {
        await interaction.reply({ content: "⚠️ No audio is currently playing in this server.", ephemeral: true });
        return;
      }
      player.player.pause();
      await interaction.reply("⏸️ Audio playback paused.");
      return;
    }

    if (subcommand === "resume") {
      if (!player) {
        await interaction.reply({ content: "⚠️ No active audio player found.", ephemeral: true });
        return;
      }
      player.player.unpause();
      await interaction.reply("▶️ Audio playback resumed.");
      return;
    }

    if (subcommand === "skip") {
      if (!player) {
        await interaction.reply({ content: "⚠️ No audio player is active.", ephemeral: true });
        return;
      }
      const skipped = player.currentTrack;
      playNextTrack(guildId);
      await interaction.reply(`⏭️ Skipped **${skipped?.title || "current track"}**.`);
      return;
    }

    if (subcommand === "stop") {
      stopMusic(guildId);
      await interaction.reply("⏹️ Stopped playback and disconnected from voice channel.");
      return;
    }

    if (subcommand === "volume") {
      const volume = interaction.options.getInteger("percent", true);
      if (!player) {
        await interaction.reply({ content: "⚠️ Jax is not currently in a voice channel.", ephemeral: true });
        return;
      }
      player.volume = volume;
      await interaction.reply(`🔊 Volume set to **${volume}%**.`);
      return;
    }

    if (subcommand === "nowplaying") {
      if (!player || !player.currentTrack) {
        await interaction.reply({ content: "ℹ️ Nothing is currently playing.", ephemeral: true });
        return;
      }

      const embed = new EmbedBuilder()
        .setColor(THEME.PRIMARY)
        .setTitle("🎵 Now Playing")
        .setDescription(`>>> **${player.currentTrack.title}**\nCategory: \`${player.currentTrack.category.toUpperCase()}\`\nVolume: \`${player.volume}%\` • Loop: \`${player.isLooping ? "On" : "Off"}\``)
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (subcommand === "queue") {
      if (!player || (player.queue.length === 0 && !player.currentTrack)) {
        await interaction.reply({ content: "ℹ️ The queue is currently empty. Use `/music play` to add focus audio!", ephemeral: true });
        return;
      }

      const queueList = player.queue.slice(0, 5).map((t, i) => `${i + 1}. **${t.title}** (\`${t.category}\`)`).join("\n");

      const embed = new EmbedBuilder()
        .setColor(THEME.PRIMARY)
        .setTitle("🎶 Focus Audio Queue")
        .setDescription(
          `>>> **Currently Playing:**\n🎵 **${player.currentTrack?.title || "None"}**\n\n**Up Next:**\n${queueList || "*No additional tracks in queue.*"}`
        )
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (subcommand === "repeat") {
      const enabled = interaction.options.getBoolean("enabled", true);
      if (!player) {
        await interaction.reply({ content: "⚠️ No active audio player found.", ephemeral: true });
        return;
      }
      player.isLooping = enabled;
      await interaction.reply(`🔁 Repeat loop mode is now **${enabled ? "ENABLED" : "DISABLED"}**.`);
      return;
    }
  }
};
