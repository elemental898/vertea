module.exports = {
  pluginOptions: {
    electronBuilder: {
      nodeIntegration: true,
      customFileProtocol: './',
      builderOptions: {
        appId: "io.github.elemental898.vertea",
        productName: "Vertea",
        publish: "never",
        linux: {
          category: "Utility",
          description: "Vertea - open-source weekly planner focused on privacy. Fork of WeekToDo.",
          target: ["deb", "rpm", "pacman","AppImage"],
          icon: "build/icon.png",
        },
        win: {
          target: ["nsis"],
        },
        mac: {
          category: "public.app-category.productivity",
          target: ["dmg", "pkg"],
        },
      },
    },
  }
};
