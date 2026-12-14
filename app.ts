import 'dotenv/config';
import {Client, EmbedBuilder, Events, GatewayIntentBits} from 'discord.js';
import {ChatInputCommandInteraction} from "discord.js";
import e from "express";

const base_url = "https://louve.saperate.workers.dev/api/"
const base_header = {
    "Authorization" : 'Bearer ' + process.env.API_KEY,
    "Content-Type": "application/json",
}

const client = new Client({intents: []});

// A cache linking discord accounts to their user_id in order to reduce api calls
// Type : string (discord_id) -> JSON (user_id, default_group_id)
interface LinkCache {
    user_id: string;
    default_group_id: string;
}
let discord_link_cache : Map<string, LinkCache> = new Map<string, LinkCache>()

// A map linking user ids to their active groups. If a user is not in this map,
// the group used should be the default set in LinkCache
// TODO Reset every 3 hours
let users_active_groups : Map<string, string> = new Map<string, string>()


client.on(Events.ClientReady, readyClient => {
    console.log(`Logged in as ${readyClient.user.tag}!`);
});

client.on(Events.InteractionCreate, async interaction => {
    if (!interaction.isChatInputCommand()) return;

    // The command author's Louve ID
    let author_id = await get_user_id_from_discord_id(interaction.user.id)
    if(author_id == undefined && interaction.commandName != "register"){
        await interaction.reply("Seems you haven't registered yet, do /register first!")
        return
    }

    switch (interaction.commandName) {
        case "points":
            await on_points_command(interaction, author_id);
            break;
        case "group":
            await on_group_command(interaction, author_id);
            break;
        case "register":
            await on_register_user_command(interaction);
            break;
        case "score":
            await on_score_command(interaction, author_id);
            break;
        case "info":
            await on_info_command(interaction, author_id);
            break;
        default :
            return
    }
});

client.login(process.env.DISCORD_TOKEN);

async function on_points_command(interaction: ChatInputCommandInteraction, author_id : string) {
    await interaction.reply("Processing...")
    
    let other_user = interaction.options.getUser("user_id");
    let user_id = get_user_id_from_discord_id(other_user?.id)
    if(user_id == undefined){
        await interaction.editReply("The user your mentioned does not seem to be registered!")
        return
    }
    
    let amount = interaction.options.getInteger("amount")
    let reason = interaction.options.getString("reason")
    if(reason == null){
        reason = ""
    }
    
    const res = await fetch(base_url + "create_transaction", {
        method : "POST",
        credentials: "include",
        headers: base_header,
        body : JSON.stringify({
            "group_id" : get_user_active_group(author_id),
            "user_id" : user_id,
            "author_id" : author_id,
            "reason" : reason,
            "amount" : amount,
        })
    })
    
    if(res.status != 200){
        await interaction.editReply(res.statusText)
        return
    }
    
    const {new_score, group_name, transaction_id} = await res.json()

    const embed = new EmbedBuilder()
        .setColor(0xFFFFFF)
        .setTitle('Points updated!')
        .setDescription(other_user?.displayName + "\'s score is now: " + new_score)
        .addFields(
            { name: 'Group',  value: group_name, inline: true},
            { name: 'Amount',  value: amount + " points", inline: true},
            { name: 'Reason', value: reason, inline: false}
        )
        .setTimestamp()
        .setFooter({ text: 'transaction_id : ' + transaction_id });
    await interaction.editReply({content: null, embeds: [embed]})
}

async function on_group_command(interaction: ChatInputCommandInteraction, author_id : string) {

}

async function on_register_user_command(interaction: ChatInputCommandInteraction) {
    
}

async function on_score_command(interaction: ChatInputCommandInteraction, author_id : string) {

}

async function on_info_command(interaction: ChatInputCommandInteraction, author_id : string) {

}

async function get_user_id_from_discord_id(discord_id : string | undefined) {
    if(discord_id == undefined){
        return undefined
    }
    
    if(discord_link_cache.has(discord_id)){
        return discord_link_cache.get(discord_id)?.user_id;
    }

    //It isn't in cache, find it and add it to the cache
    const res = await fetch(base_url + "discord/get_link_user_info", {
        method : "POST",
        credentials: "include",
        headers: base_header,
        body : JSON.stringify({
            "discord_id" : discord_id,
        })
    })

    if(res.status != 200){
        return undefined
    }
    let {user_id, default_group_id} = await res.json()
    discord_link_cache.set(discord_id, {
        "user_id" : user_id,
        "default_group_id" : default_group_id
    })
    
    return user_id
}

// Returns the user's temporary active group, or if it doesn't exist, the user's default group
async function get_user_active_group(user_id : string){
    if(users_active_groups.has(user_id)){
        return users_active_groups.get(user_id)
    }
    
    //The user had no active group, send the default group back and set it as active
     for(let link of discord_link_cache.values()){
         if(link.user_id == user_id){
             users_active_groups.set(user_id, link.default_group_id)
             return link.default_group_id
         }
     }
     throw new Error("Tried to get user active group whilst user cache got cleared!")
}