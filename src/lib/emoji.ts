/**
 * A curated emoji collection for category icons.
 *
 * Zero dependencies on purpose: a full picker library costs hundreds of
 * kilobytes for a field that only needs a couple of hundred good choices.
 */
export const EMOJI_GROUPS: { key: string; emojis: string[] }[] = [
  {
    key: "work",
    emojis: ["💼", "🗂️", "📁", "📊", "📈", "📋", "📝", "📌", "📎", "🖋️", "✏️", "💻", "🖥️", "⌨️", "🗄️", "🧮", "📆", "🗓️", "⏰", "🔍"]
  },
  {
    key: "home",
    emojis: ["🏠", "🏡", "🛏️", "🛋️", "🧹", "🧺", "🍽️", "🍳", "🛒", "🧻", "🧴", "🔧", "🔨", "🪛", "🧰", "💡", "🔌", "🚿", "🧽", "🪴"]
  },
  {
    key: "people",
    emojis: ["👋", "🤝", "🫂", "👨‍👩‍👧", "👶", "🧒", "🧑", "👵", "👴", "🎂", "🎉", "🎈", "🎁", "💌", "💬", "🫶", "❤️", "👥", "🧑‍🤝‍🧑", "🙌"]
  },
  {
    key: "health",
    emojis: ["🧘", "🏃", "🚶", "🚴", "🏋️", "🤸", "😴", "💧", "🥗", "🥦", "🍎", "🍌", "💊", "🩺", "🦷", "🧠", "🌿", "🍀", "☀️", "🌙"]
  },
  {
    key: "fun",
    emojis: ["🎮", "🎯", "🎲", "🧩", "🎧", "🎵", "🎬", "📺", "📚", "📖", "✈️", "🗺️", "🏖️", "🏕️", "⚽", "🎾", "🎨", "🎸", "📷", "🍻"]
  },
  {
    key: "money",
    emojis: ["💰", "💳", "🏦", "💵", "🪙", "🧾", "💸", "🛍️", "🏷️", "🚗", "⛽", "📦", "🛠️", "🔑", "🏆", "⭐", "🔥", "✅", "❓", "🗑️"]
  }
];
