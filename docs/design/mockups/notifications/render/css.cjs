const path = require("path"), fs = require("fs")
const store = path.resolve("../../node_modules/.pnpm")
const postcss = require(path.join(store, "postcss@8.5.35/node_modules/postcss"))
const tw = require("@tailwindcss/postcss")
const file = path.resolve("app/globals.css")
postcss([tw({ base: path.resolve(".") })]).process(fs.readFileSync(file, "utf8"), { from: file }).then((r) => {
  fs.writeFileSync(process.argv[2], r.css); console.log("css", r.css.length)
}).catch((e) => { console.error(e); process.exit(1) })
