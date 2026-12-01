import {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  type MessageActionRowComponentBuilder
} from "discord.js";
import { activeGuildPlayers } from "../../bots/jax/modules/musicService.js";
import { THEME } from "../../utils/theme.js";

export function buildJaxDashboard(guildId: string): {
  embed: EmbedBuilder;
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[];
} {
  const activePlayer = activeGuildPlayers.get(guildId);

  const embed = new EmbedBuilder()
    .setColor(activePlayer?.currentTrack ? THEME.SUCCESS : THEME.PRIMARY)
    .setTitle("🎶 Jax Focus & Ambience Music Station")
    .setFooter({ text: "Jax • Curated Background Ambience For Deep Work" })
    .setTimestamp();

  if (activePlayer && activePlayer.currentTrack) {
    embed.setDescription(
      `>>> 🎵 **NOW STREAMING**\n` +
      `📌 **Track:** **${activePlayer.currentTrack.title}**\n` +
      `📂 **Genre:** \`${activePlayer.currentTrack.category.toUpperCase()}\`\n` +
      `🔊 **Volume:** \`${activePlayer.volume}%\` | 🔁 **Loop:** \`${activePlayer.isLooping ? "ON" : "OFF"}\`\n` +
      `📜 **Queued:** \`${activePlayer.queue.length}\` upcoming tracks\n\n` +
      `*Use the controls below to pause, skip, change volume, or switch focus genres!*`
    );
  } else {
    embed.setDescription(
      `>>> ☕ **READY FOR FOCUS WORK**\n` +
      `Select any focus audio category from the dropdown menu below.\n` +
      `*(Make sure you are connected to a voice channel like \`#focus-with-music\`!)*`
    );
  }

  const components: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [];

  // Row 1: 10 Focus Genres Select Menu
  const genreMenu = new StringSelectMenuBuilder()
    .setCustomId("menu:jax:select_genre")
    .setPlaceholder("🎧 Choose Focus Ambience Genre...")
    .addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel("Lofi Focus Beats")
        .setDescription("Chill hip-hop beats for steady concentration")
        .setValue("lofi")
        .setEmoji("🎧"),
      new StringSelectMenuOptionBuilder()
        .setLabel("Cafe Ambience & Chatter")
        .setDescription("Soft background murmurs and coffee shop warmth")
        .setValue("cafe")
        .setEmoji("☕"),
      new StringSelectMenuOptionBuilder()
        .setLabel("Rain Sounds & Thunder")
        .setDescription("Relaxing rainfall and gentle distant thunder")
        .setValue("rain")
        .setEmoji("🌧️"),
      new StringSelectMenuOptionBuilder()
        .setLabel("Nature & Forest")
        .setDescription("Birds, gentle breeze, and woodland tranquility")
        .setValue("nature")
        .setEmoji("🌲"),
      new StringSelectMenuOptionBuilder()
        .setLabel("Classical Symphony")
        .setDescription("Timeless Mozart, Bach, and orchestral clarity")
        .setValue("classical")
        .setEmoji("🎻"),
      new StringSelectMenuOptionBuilder()
        .setLabel("Solo Focus Piano")
        .setDescription("Peaceful minimalist piano melodies")
        .setValue("piano")
        .setEmoji("🎹"),
      new StringSelectMenuOptionBuilder()
        .setLabel("Smooth Jazz Cafe")
        .setDescription("Warm jazz chords and late-night focus groove")
        .setValue("jazz")
        .setEmoji("🎷"),
      new StringSelectMenuOptionBuilder()
        .setLabel("Deep Focus Waves")
        .setDescription("Binaural beats and alpha waves for high performance")
        .setValue("deep_focus")
        .setEmoji("🧠"),
      new StringSelectMenuOptionBuilder()
        .setLabel("White & Brown Noise")
        .setDescription("Consistent noise mask to block out room distractions")
        .setValue("white_noise")
        .setEmoji("📻"),
      new StringSelectMenuOptionBuilder()
        .setLabel("Ethereal Space Ambient")
        .setDescription("Drifting ambient synths and cosmos soundscapes")
        .setValue("ambient")
        .setEmoji("🌌")
    );

  components.push(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(genreMenu));

  // Row 2: Transport Controls
  const transportRow = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("btn:jax:pause_resume")
      .setLabel("⏯️ Play / Pause")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("btn:jax:skip")
      .setLabel("⏭️ Skip")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("btn:jax:loop")
      .setLabel(activePlayer?.isLooping ? "🔁 Looping (ON)" : "🔁 Loop (OFF)")
      .setStyle(activePlayer?.isLooping ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("btn:jax:stop")
      .setLabel("⏹️ Stop & Leave")
      .setStyle(ButtonStyle.Danger)
  );

  components.push(transportRow);

  // Row 3: Volume Presets & Custom Volume Modal Button
  const volumeRow = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("btn:jax:vol_30")
      .setLabel("🔉 30%")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("btn:jax:vol_50")
      .setLabel("🔉 50%")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("btn:jax:vol_70")
      .setLabel("🔊 70%")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("btn:jax:vol_100")
      .setLabel("🔊 100%")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("btn:jax:vol_custom")
      .setLabel("⚙️ Custom Vol (Popup)")
      .setStyle(ButtonStyle.Primary)
  );

  components.push(volumeRow);

  return { embed, components };
}
