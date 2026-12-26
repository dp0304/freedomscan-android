/**
 * The window behind the app, in dark mode too. Expo writes `backgroundColor` into values/colors.xml only, so on a phone
 * in dark mode a light window stood behind the app whenever Android made it again before the first picture was drawn.
 */
const { AndroidConfig, withAndroidColorsNight } = require("expo/config-plugins");

module.exports = (config, { backgroundColor }) =>
  withAndroidColorsNight(config, (c) => {
    c.modResults = AndroidConfig.Colors.assignColorValue(c.modResults, { name: "activityBackground", value: backgroundColor });
    return c;
  });
