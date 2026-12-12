const path=require('node:path');
require('esbuild').build({entryPoints:[path.join(__dirname,'../renderer/planet.js')],outfile:path.join(__dirname,'../renderer/planet.bundle.js'),bundle:true,minify:true,format:'iife',platform:'browser',target:'chrome140',legalComments:'linked'}).catch(error=>{console.error(error.message);process.exitCode=1;});
