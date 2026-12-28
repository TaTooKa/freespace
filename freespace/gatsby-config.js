module.exports = {
  siteMetadata: {
    siteTitle: `Free Space`,
    defaultTitle: `Free Space`,
    siteTitleShort: `freespace`,
    siteDescription: `Free Space RPG website`,
    appVersion: `1.6.0`,
    siteUrl: `https://freespace-rpg.vercel.app`,
    siteAuthor: `@tatooka`,
    siteImage: `/banner.png`,
    siteLanguage: `en`,
    themeColor: `#181d24`,
    basePath: `/`,
  },
  trailingSlash: `never`,
  plugins: [
    {
      resolve: `@rocketseat/gatsby-theme-docs`,
      options: {
        configPath: `src/config`,
        docsPath: `src/docs`,
        yamlFilesPath: `src/yamlFiles`,
        repositoryUrl: `https://github.com/TaTooKa/freespace`,
      },
    },
    {
      resolve: `gatsby-plugin-manifest`,
      options: {
        name: `Free Space`,
        short_name: `freespace`,
        start_url: `/`,
        background_color: `#181d24`,
        theme_color: `#181d24`,
        display: `standalone`,
        icon: `static/favicon.png`,
      },
    },
    `gatsby-plugin-sitemap`,
    {
      resolve: `gatsby-plugin-canonical-urls`,
      options: {
        siteUrl: `https://freespace-rpg.vercel.app`,
      },
    },
    `gatsby-plugin-offline`,
  ],
};
