import { looks } from "@/shared/look"

/** The one place on the device where the preferences are kept. */
export const storedAs = "preferences"

/**
 * Sets the chosen look before the page is drawn, so that a dark room sees no white flash. It runs
 * in the page itself, without React. With nothing stored, or storage refused, the defaults stand.
 */
export const firstPaintScript = `try{
const stored=JSON.parse(localStorage.getItem(${JSON.stringify(storedAs)})),looks=${JSON.stringify(looks)};
for(const name in looks)if(looks[name].includes(stored[name]))document.documentElement.dataset[name]=stored[name]
}catch{}`
