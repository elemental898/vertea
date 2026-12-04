module.exports = {
  pluginOptions: {
    electronBuilder: {
      nodeIntegration: true,
      customFileProtocol: './',
      builderOptions: {
        appId: "io.github.elemental898.vertea",
        productName: "Vertea",
        linux: {
          category: "Utility",
          description: "Vertea - open-source weekly planner focused on privacy. Fork of WeekToDo.",
          target: ["deb", "rpm", "pacman","AppImage"],
          icon: "build/icon.png",
        },
        win: {
          target: ["nsis"],
          icon: "build/icon.ico",
        },
        mac: {
          category: "public.app-category.productivity",
          target: ["dmg", "pkg"],
          icon: "build/icon.icns",
        },
      },
    },
  }
};
