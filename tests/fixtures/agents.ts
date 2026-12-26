const apple = "AppleWebKit/605.1.15 (KHTML, like Gecko)"
const chromium = "AppleWebKit/537.36 (KHTML, like Gecko)"
const iphone = `Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) ${apple}`
const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"
const android = `Mozilla/5.0 (Linux; Android 10; K) ${chromium}`
const windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64"

/** What browsers say that they are. */
export const agents = {
  safariOnIphone: `${iphone} Version/18.5 Mobile/15E148 Safari/604.1`,
  chromeOnIphone: `${iphone} CriOS/140.0.0.0 Mobile/15E148 Safari/604.1`,
  edgeOnIphone: `${iphone} Version/18.0 EdgiOS/140.0.0.0 Mobile/15E148 Safari/604.1`,
  firefoxOnIphone: `${iphone} FxiOS/140.0 Mobile/15E148 Safari/605.1.15`,
  /** A page inside another app, such as one for messages. */
  insideAnIphoneApp: `${iphone} Mobile/15E148`,
  searchAppOnIphone: `${iphone} GSA/380.0.0 Mobile/15E148 Safari/604.1`,
  safariOnIpad: `Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) ${apple} Version/18.5 Mobile/15E148 Safari/604.1`,
  safariOnMac: `${mac} ${apple} Version/18.5 Safari/605.1.15`,
  insideAMacApp: `${mac} ${apple}`,
  chromeOnMac: `${mac} ${chromium} Chrome/140.0.0.0 Safari/537.36`,
  firefoxOnMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0",
  chromeOnAndroid: `${android} Chrome/140.0.0.0 Mobile Safari/537.36`,
  chromeOnAndroidTablet: `${android} Chrome/140.0.0.0 Safari/537.36`,
  samsungOnAndroid: `${android} SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36`,
  insideAnAndroidApp: `Mozilla/5.0 (Linux; Android 15; K; wv) ${chromium} Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36`,
  firefoxOnAndroid: "Mozilla/5.0 (Android 15; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0",
  edgeOnWindows: `${windows}) ${chromium} Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0`,
  firefoxOnWindows: `${windows}; rv:143.0) Gecko/20100101 Firefox/143.0`,
  olderFirefoxOnWindows: `${windows}; rv:142.0) Gecko/20100101 Firefox/142.0`,
  firefoxOnLinux: "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
}
