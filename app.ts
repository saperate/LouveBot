import 'dotenv/config';
import {Client, EmbedBuilder, Events, GatewayIntentBits} from 'discord.js';
import {ChatInputCommandInteraction} from "discord.js";
import {CronJob} from "cron";

const base_url = "https://louve.saperate.workers.dev/api/"
//const base_url = "http://127.0.0.1:8787/api/" //Testing api url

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

interface ActiveGroup {
    group_id: string;
    destroy_on_next: boolean; //True if the next time the system clears active groups, this will be cleared
}
// A map linking user ids to their active groups.
// If a user is not in this map, the group used should be the default set in LinkCache.
// Starts off with destroy_on_next at false. after 1.5 hours, it is set to true. After an additional 1.5h it is cleared
let users_active_groups : Map<string, ActiveGroup> = new Map<string, ActiveGroup>()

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
            await on_register_user_command(interaction, author_id);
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
    
    let group_id = await get_user_active_group(author_id)
    
    let other_user = interaction.options.getUser("user");
    let user_id = await get_user_id_from_discord_id(other_user?.id)
    if(user_id == undefined || group_id == undefined){
        await interaction.editReply("The user your mentioned was not registered or you are not part of a group!")
        return
    }
    
    let amount = interaction.options.getInteger("amount")
    let reason = interaction.options.getString("reason")
    if(reason == null){
        reason = ""
    }
    
    const res = await fetch(base_url + "create_transaction", { // TODO make it so author cannot be user
        method : "POST",
        credentials: "include",
        headers: base_header,
        body : JSON.stringify({
            "group_id" : group_id,
            "user_id" : user_id,
            "author_id" : author_id,
            "reason" : reason,
            "amount" : amount,
        })
    })
    
    if(res.status != 200){
        await interaction.editReply((await res.json()).error + ": " + res.statusText)
        return
    }
    
    const {new_score, group_name, transaction_id} = await res.json()

    if(reason == ""){
        reason = "No reason provided"
    }
    const embed = new EmbedBuilder()
        .setColor(0xAAAAAA)
        .setTitle('Points updated!')
        .setDescription("## " + interaction.user?.displayName + " has changed " + other_user?.displayName + "\'s score in " + group_name + "!")
        .addFields(
            { name: '\u200B', value: '\u200B' },
            { name: 'Amount',  value: amount + " points", inline: true},
            { name: 'New score',  value: new_score + " points", inline: true},
            { name: 'Reason',  value: reason, inline: false},
            { name: '\u200B', value: '\u200B' },
        )
        .setTimestamp()
        .setFooter({ text: 'transaction_id : ' + transaction_id });
    await interaction.editReply({content: null, embeds: [embed]})
}

async function on_group_command(interaction: ChatInputCommandInteraction, author_id : string) {
    switch (interaction.options.getSubcommandGroup()){
        case "switch" :
            await on_group_switch_subcommand_group(interaction, author_id);
            return
    }
    switch (interaction.options.getSubcommand()){
        case "create" :
            await on_group_create_subcommand(interaction, author_id);
            break
        case "join" :
            await on_group_join_subcommand(interaction, author_id);
            break
        case "kick" :
            await on_group_kick_subcommand(interaction, author_id);
            break
        default :
            return
    }
}

async function on_group_switch_subcommand_group(interaction: ChatInputCommandInteraction, author_id : string){
    switch (interaction.options.getSubcommand()){
        case "temp" :
            await on_group_switch_temp_command(interaction, author_id);
            break
        case "default" :
            await on_group_switch_default_command(interaction, author_id);
            break
        default :
            return
    }
}

async function on_group_switch_temp_command(interaction: ChatInputCommandInteraction, author_id : string){
    await interaction.reply("Processing...")
    
    let group_name = interaction.options.getString("group_name") + ""
    let group_id = await get_group_id_from_name(author_id, group_name)
    
    if(group_id == undefined){
        await interaction.editReply("Cannot switch to group '" + group_name + "', Group not found")
        return
    }
    
    users_active_groups.set(author_id, {group_id: group_id, destroy_on_next: false})
    const embed = new EmbedBuilder()
        .setColor(0xAAAAAA)
        .setTitle('Switched groups!')
        .setDescription("## " + "Your group was temporarily switched to " + group_name)
        .setTimestamp()
        .setFooter({ text: 'group_id : ' + group_id });
    await interaction.editReply({content: null, embeds: [embed]})
}

async function on_group_switch_default_command(interaction: ChatInputCommandInteraction, author_id : string){
    await interaction.reply("Processing...")

    let group_name = interaction.options.getString("group_name") + ""
    let group_id = await get_group_id_from_name(author_id, group_name)

    if(group_id == undefined){
        await interaction.editReply("Cannot switch to group '" + group_name + "', Group not found")
        return
    }

    discord_link_cache.set(interaction.user.id, {user_id: author_id, default_group_id: group_id})
    users_active_groups.set(author_id, {group_id: group_id, destroy_on_next: false})
    
    const res = await fetch(base_url + "discord/set_user_default_group", {
        method : "POST",
        credentials: "include",
        headers: base_header,
        body : JSON.stringify({
            "discord_id" : interaction.user.id,
            "group_id" : group_id,
            "author_id" : author_id,
        })
    })

    if(res.status != 200){
        await interaction.editReply((await res.json()).error + ": " + res.statusText)
        return
    }
    const embed = new EmbedBuilder()
        .setColor(0xAAAAAA)
        .setTitle('Default group switched!')
        .setDescription("## " + "Your default group was switched to " + group_name)
        .setTimestamp()
        .setFooter({ text: 'group_id : ' + group_id });
    await interaction.editReply({content: null, embeds: [embed]})
}

async function on_group_create_subcommand(interaction: ChatInputCommandInteraction, author_id : string){
    await interaction.reply("Processing...")

    let group_name = interaction.options.getString("name")
    let group_password = interaction.options.getString("password")

    const res = await fetch(base_url + "create_group", {
        method : "POST",
        credentials: "include",
        headers: base_header,
        body : JSON.stringify({
            "group_name" : group_name,
            "group_password" : group_password,
            "author_id" : author_id,
        })
    })

    if(res.status != 200){
        await interaction.editReply((await res.json()).error + ": " + res.statusText)
        return
    }

    const {group_id} = await res.json()

    if(await get_user_active_group(author_id) == undefined){
        const link_res = await fetch(base_url + "discord/set_user_default_group", {
            method : "POST",
            credentials: "include",
            headers: base_header,
            body : JSON.stringify({
                "group_id" : group_id,
                "discord_id" : interaction.user.id,
                "author_id" : author_id,
            })
        })
        discord_link_cache.set(interaction.user.id, {user_id : author_id, default_group_id : group_id})
        users_active_groups.set(author_id, {group_id : group_id, destroy_on_next : false})

        if(link_res.status != 200){
            await interaction.editReply((await res.json()).error + ": " + res.statusText)
            return
        }
    }

    const embed = new EmbedBuilder()
        .setColor(0xAAAAAA)
        .setTitle('Group created!')
        .setDescription("## " + "Welcome to the world, " + group_name + " :D")
        .setTimestamp()
        .setFooter({ text: 'group_id : ' + group_id });
    await interaction.editReply({content: null, embeds: [embed]})
}

async function on_group_join_subcommand(interaction: ChatInputCommandInteraction, author_id : string){
    await interaction.reply("Processing...")

    let group_id = interaction.options.getString("id")
    let group_password = interaction.options.getString("password")
    if(group_id == null){
        await interaction.editReply("group_id was wrong or empty!")
        return
    }

    const res = await fetch(base_url + "add_user_to_group", {
        method : "POST",
        credentials: "include",
        headers: base_header,
        body : JSON.stringify({
            "group_id" : group_id,
            "group_password" : group_password,
            "user_id" : author_id,
            "author_id" : author_id,
        })
    })

    if(res.status != 200){
        await interaction.editReply((await res.json()).error + ": " + res.statusText)
        return
    }

    const {group_name} = await res.json()

    if(await get_user_active_group(author_id) == undefined){
        const link_res = await fetch(base_url + "discord/set_user_default_group", {
            method : "POST",
            credentials: "include",
            headers: base_header,
            body : JSON.stringify({
                "group_id" : group_id,
                "discord_id" : interaction.user.id,
                "author_id" : author_id,
            })
        })
        discord_link_cache.set(interaction.user.id, {user_id : author_id, default_group_id : group_id})
        users_active_groups.set(author_id, {group_id : group_id, destroy_on_next : false})

        if(link_res.status != 200){
            await interaction.editReply((await res.json()).error + ": " + res.statusText)
            return
        }
    }

    const embed = new EmbedBuilder()
        .setColor(0x00FF00)
        .setTitle('Joined group!')
        .setDescription("## " + "Welcome to "+ group_name +", " + interaction.user.displayName + " :D")
        .setTimestamp()
        .setFooter({ text: 'group_id : ' + group_id });
    await interaction.editReply({content: null, embeds: [embed]})
}

async function on_group_kick_subcommand(interaction: ChatInputCommandInteraction, author_id : string){
    await interaction.reply("Processing...")

    let group_id = await get_user_active_group(author_id)
    let group_password = interaction.options.getString("password")
    if(group_id == null){
        await interaction.editReply("group_id was wrong or empty!")
        return
    }

    let other_user = interaction.options.getUser("user");
    let user_id = await get_user_id_from_discord_id(other_user?.id)
    if(user_id == undefined || other_user == null){
        await interaction.editReply("The user your mentioned was not registered!")
        return
    }

    const res = await fetch(base_url + "kick_user_from_group", {
        method : "POST",
        credentials: "include",
        headers: base_header,
        body : JSON.stringify({
            "group_id" : group_id,
            "group_password" : group_password,
            "user_id" : user_id,
            "author_id" : author_id,
        })
    })

    if(res.status != 200){
        await interaction.editReply((await res.json()).error + ": " + res.statusText)
        return
    }

    if(discord_link_cache.get(user_id)?.default_group_id == group_id) { // We know its loaded cause we just looked it up
        const link_res = await fetch(base_url + "discord/set_user_default_group", {
            method: "POST",
            credentials: "include",
            headers: base_header,
            body: JSON.stringify({
                "group_id": undefined,
                "discord_id": interaction.user.id,
                "author_id": author_id,
            })
        })
        discord_link_cache.delete(other_user.id)
        users_active_groups.delete(user_id)
        
        if(link_res.status != 200){
            await interaction.editReply((await res.json()).error + ": " + res.statusText)
            return
        }
    }

    const embed = new EmbedBuilder()
        .setColor(0xFF0000)
        .setTitle('Kicked user from group')
        .setDescription("## " + "Goodbye " + interaction.user.displayName)
        .setTimestamp()
        .setFooter({ text: 'group_id : ' + group_id });
    await interaction.editReply({content: null, embeds: [embed]})
}

async function on_register_user_command(interaction: ChatInputCommandInteraction, author_id : string | undefined) {
    await interaction.reply("Processing...")
    if(author_id != undefined){
        await interaction.editReply("You were already registered! Louve user_id: " + author_id)
        return
    }
    
    const res = await fetch(base_url + "create_user", {
        method : "POST",
        credentials: "include",
        headers: base_header,
        body : JSON.stringify({
            "display_name" : interaction.user.username,
            "discord_id" : interaction.user.id
        })
    })
    let data = await res.json()
    if(res.status != 200){
        await interaction.editReply("There was an error in your account registration")
        console.log(res)
        console.log(data)
    }
    let {user_id} = data
    await interaction.editReply("Your account was successfully registered! User_id: " + user_id)
}

async function on_score_command(interaction: ChatInputCommandInteraction, author_id : string) {
    switch (interaction.options.getSubcommand()){
        case "user" :
            await on_score_user_subcommand(interaction, author_id);
            break
        case "group" :
            await on_score_group_subcommand(interaction, author_id);
            break
        default :
            return
    }
}

async function on_score_user_subcommand(interaction: ChatInputCommandInteraction, author_id : string){
    await interaction.reply("Processing...")
    
    let group_id = await get_user_active_group(author_id)
    if(group_id == null){
        await interaction.editReply("group_id was wrong or empty!")
        return
    }

    let other_user = interaction.options.getUser("user");
    if(other_user == null){
        other_user = interaction.user
    }
    let user_id = await get_user_id_from_discord_id(other_user?.id)
    if(user_id == undefined){
        await interaction.editReply("The user your mentioned was not registered!")
        return
    }

    const res = await fetch(base_url + "get_user_score", {
        method : "POST",
        credentials: "include",
        headers: base_header,
        body : JSON.stringify({
            "group_id" : group_id,
            "user_id" : user_id,
            "author_id" : author_id
        })
    })
    if(res.status != 200){
        await interaction.editReply((await res.json()).error + ": " + res.statusText)
        return
    }
    const {score} = await res.json()

    const embed = new EmbedBuilder()
        .setColor(0xAAAAAA)
        .setTitle(other_user?.displayName + '\'s score')
        .setDescription("## " + score + " points! ")
        .setTimestamp()
        .setFooter({ text: 'user_id : ' + user_id });
    await interaction.editReply({content: null, embeds: [embed]})
}

async function on_score_group_subcommand(interaction: ChatInputCommandInteraction, author_id : string){
    await interaction.reply("Processing...")

    let group_id = await get_user_active_group(author_id)
    if(group_id == null){
        await interaction.editReply("group_id was wrong or empty!")
        return
    }

    const res = await fetch(base_url + "get_group_info", {
        method : "POST",
        credentials: "include",
        headers: base_header,
        body : JSON.stringify({
            "group_id" : group_id,
            "author_id" : author_id
        })
    })
    if(res.status != 200){
        await interaction.editReply((await res.json()).error + ": " + res.statusText)
        return
    }
    let {group} = await res.json()
    
    let {group_name, scores} = group
    scores = JSON.parse(scores)
    
    let fields = []
    fields.push({ name: '\u200B', value: '\u200B' })
    for (let id in scores){
        let display_name = await get_display_name_from_user_id(id)
        fields.push({name : String(display_name == undefined ? id : display_name), value: String(scores[id]), inline: true})
    }
    fields.push({ name: '\u200B', value: '\u200B' })
    
    const embed = new EmbedBuilder()
        .setColor(0xAAAAAA)
        .setTitle(group_name + '\'s scores')
        .setDescription(" ")
        .addFields(fields)
        .setTimestamp()
        .setFooter({ text: 'group_id : ' + group_id });
    await interaction.editReply({content: null, embeds: [embed]})
}

async function on_info_command(interaction: ChatInputCommandInteraction, author_id : string) {
    switch (interaction.options.getSubcommandGroup()){
        case "transactions" :
            await on_info_transactions_subcommand_group(interaction, author_id);
            return
    }
    switch (interaction.options.getSubcommand()){
        case "user" :
            await on_info_user_subcommand(interaction, author_id);
            break
        default:
            return
    }
}

async function on_info_transactions_subcommand_group(interaction: ChatInputCommandInteraction, author_id : string) {
    switch (interaction.options.getSubcommand()){
        case "user" :
            await on_info_transactions_user_subcommand(interaction, author_id);
            break
        case "group" :
            await on_info_transactions_group_subcommand(interaction, author_id);
            break
        default:
            return
    }
}

async function on_info_transactions_user_subcommand(interaction: ChatInputCommandInteraction, author_id : string) {
    await interaction.reply("Processing...")
    
    let amount = interaction.options.getInteger("amount")
    if(amount == undefined){
        amount = 5
    }
    
    let other_user = interaction.options.getUser("user");
    if(other_user == null){
        other_user = interaction.user
    }
    let user_id = await get_user_id_from_discord_id(other_user?.id)
    if(user_id == undefined){
        await interaction.editReply("The user your mentioned was not registered!")
        return
    }

    let group_id = await get_user_active_group(author_id)
    if(group_id == null){
        await interaction.editReply("You do not have an active group!")
        return
    }
    
    const res = await fetch(base_url + "get_user_transactions", {
        method : "POST",
        credentials: "include",
        headers: base_header,
        body : JSON.stringify({
            "group_id" : group_id,
            "user_id" : user_id,
            "amount" : amount,
            "author_id" : author_id
        })
    })

    if(res.status != 200){
        await interaction.editReply((await res.json()).error + ": " + res.statusText)
        return
    }

    let username = await get_display_name_from_user_id(user_id)
    if(username == undefined){
        username = user_id
    }
    
    let {transactions} = await res.json()

    let fields = []
    fields.push({ name: '\u200B', value: '\u200B' })
    for (let transaction of transactions){
        let author_username = await get_display_name_from_user_id(transaction.user_id)
        if(author_username == undefined){
            author_username = author_id
        }
            
            
        fields.push({name : "User: " + username, value: "Author: " + author_username, inline: false})
        fields.push({name : "Reason:", value: String(transaction.reason) + " ", inline: false})
        fields.push({name : "Amount: " + String(transaction.amount), value: "\u200B ", inline: true})
    }
    fields.push({ name: '\u200B', value: '\u200B' })

    const embed = new EmbedBuilder()
        .setColor(0xAAAAAA)
        .setTitle(username + '\'s last '+ amount +' transactions')
        .setDescription(" ")
        .addFields(fields)
        .setTimestamp()
    await interaction.editReply({content: null, embeds: [embed]})
}

async function on_info_transactions_group_subcommand(interaction: ChatInputCommandInteraction, author_id : string) {
    await interaction.reply("Processing...")

    let amount = interaction.options.getInteger("amount")
    if(amount == undefined){
        amount = 5
    }

    let group_id = await get_user_active_group(author_id)
    if(group_id == null){
        await interaction.editReply("You do not have an active group!")
        return
    }

    const res = await fetch(base_url + "get_group_transactions", {
        method : "POST",
        credentials: "include",
        headers: base_header,
        body : JSON.stringify({
            "group_id" : group_id,
            "amount" : amount,
            "author_id" : author_id
        })
    })

    if(res.status != 200){
        await interaction.editReply((await res.json()).error + ": " + res.statusText)
        return
    }

    let {group_name, transactions} = await res.json()

    let fields = []
    fields.push({ name: '\u200B', value: '\u200B' })
    for (let transaction of transactions){
        let username = await get_display_name_from_user_id(transaction.user_id)
        if(username == undefined){
            username = transaction.user_id
        }
        
        let author_username = await get_display_name_from_user_id(transaction.author_id)
        if(author_username == undefined){
            author_username = author_id
        }


        fields.push({name : "User: " + username, value: "Author: " + author_username, inline: false})
        fields.push({name : "Reason:", value: String(transaction.reason) + " ", inline: false})
        fields.push({name : "Amount: " + String(transaction.amount), value: "\u200B ", inline: true})
    }
    fields.push({ name: '\u200B', value: '\u200B' })

    const embed = new EmbedBuilder()
        .setColor(0xAAAAAA)
        .setTitle(group_name + '\'s last '+ amount +' transactions')
        .setDescription(" ")
        .addFields(fields)
        .setTimestamp()
    await interaction.editReply({content: null, embeds: [embed]})
}

async function on_info_user_subcommand(interaction: ChatInputCommandInteraction, author_id : string) {
    await interaction.reply("Processing...")
    
    const res = await fetch(base_url + "get_user_info", {
        method : "POST",
        credentials: "include",
        headers: base_header,
        body : JSON.stringify({
            "user_id" : author_id,
            "author_id" : author_id
        })
    })
    
    if(res.status != 200){
        await interaction.editReply((await res.json()).error + ": " + res.statusText)
        return
    }
    let {user} = await res.json()
    let {created_at, groups} = user
    groups = JSON.parse(groups)
    
    let active_group_id = await get_user_active_group(author_id)
    let active_group_name = get_key_from_first_value(active_group_id, groups)
    console.log(active_group_id)

    let fields = []
    fields.push({ name: '\u200B', value: '\u200B' })
    if (active_group_name != undefined) {
        fields.push({name: 'Active group:', value: " ", inline: true})
        fields.push({name: " ", value: active_group_name, inline: true})
    }
    fields.push({ name: '\u200B', value: '\u200B' })
    fields.push({ name: 'Groups:', value: " ", inline : false })
    for (let group_name in groups){
        fields.push({name : String(group_name), value: String(groups[group_name]), inline: true})
    }
    fields.push({ name: '\u200B', value: '\u200B' })
    fields.push({name: "Account creation date", value: String(created_at)})
    fields.push({ name: '\u200B', value: '\u200B' })

    const embed = new EmbedBuilder()
        .setColor(0xAAAAAA)
        .setTitle(interaction.user.displayName + '\'s info')
        .setDescription(" ")
        .addFields(fields)
        .setTimestamp()
        .setFooter({ text: 'user_id : ' + author_id });
    await interaction.editReply({content: null, embeds: [embed]})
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

    if(res.status != 200){ // This mostly just happens if the user did not have an account
        console.log(await res.json())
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
        return users_active_groups.get(user_id)?.group_id
    }
    
    //The user had no active group, send the default group back and set it as active
     for(let link of discord_link_cache.values()){
         if(link.user_id == user_id){
             if(link.default_group_id == null){
                 return undefined
             }
             users_active_groups.set(user_id, {group_id: link.default_group_id, destroy_on_next: false})
             return link.default_group_id
         }
     }
     return undefined
}

async function get_display_name_from_user_id(user_id :string){
    const res = await fetch(base_url + "get_user_info", {
        method : "POST",
        credentials: "include",
        headers: base_header,
        body : JSON.stringify({
            "user_id" : user_id,
            "author_id" : user_id
        })
    })
    if(res.status != 200){
        console.log(await res.json())
        return undefined
    }
    return (await res.json()).user.display_name
}

function get_key_from_first_value(value :any, map : any) {
    for (let key in map){
        if(String(map[key])  == String(value)){
            return key
        }
    }
    return undefined
}

async function get_group_id_from_name(user_id : string, group_name : string){
    const res = await fetch(base_url + "get_user_info", {
        method : "POST",
        credentials: "include",
        headers: base_header,
        body : JSON.stringify({
            "user_id" : user_id,
            "author_id" : user_id,
        })
    })

    if(res.status != 200){
        console.log(res.statusText)
        console.log(await res.json())
        return undefined
    }

    let {user} = await res.json()
    let {groups} = user
    groups = JSON.parse(groups)
    let group_id = groups[group_name]
    return group_id
}

function clear_active_groups() {
    for (let entry of users_active_groups){
        let group = entry[1]
        if(group == undefined || group.destroy_on_next){
            users_active_groups.delete(entry[0])
            continue
        }
        users_active_groups.set(entry[0], {group_id: group.group_id, destroy_on_next: true})
    }
}

const clear_active_groups_job = new CronJob("0 */2 * * *", async () => {
    clear_active_groups()
})
clear_active_groups_job.start()