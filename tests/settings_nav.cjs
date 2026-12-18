// Exercise the same category controls as a user, including the compact layout.
module.exports=p=>async key=>{
 const id='pref-'+key;
 if(await p.isVisible('#'+id))return;
 if(await p.isVisible('#sectionJump'))await p.selectOption('#sectionJump',id);
 else await p.locator('#prefNav [aria-controls="'+id+'"]').click();
};
