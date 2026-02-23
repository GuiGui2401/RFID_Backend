#!/usr/bin/env node
/**
 * Script to create admin user with hashed password
 * Usage: node scripts/create-admin.js <username> <email> <password>
 */

const bcrypt = require('bcryptjs');

async function main() {
    const args = process.argv.slice(2);

    if (args.length < 3) {
        console.log('Usage: node scripts/create-admin.js <username> <email> <password>');
        console.log('');
        console.log('Example:');
        console.log('  node scripts/create-admin.js admin admin@example.com admin123');
        console.log('');
        console.log('This will output the SQL INSERT statement with the hashed password.');
        process.exit(1);
    }

    const [username, email, password] = args;

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    console.log('');
    console.log('Generated password hash for user:', username);
    console.log('');
    console.log('SQL INSERT statement:');
    console.log('─'.repeat(60));
    console.log(`INSERT INTO users (username, email, password_hash, role) VALUES`);
    console.log(`('${username}', '${email}', '${passwordHash}', 'admin');`);
    console.log('─'.repeat(60));
    console.log('');
    console.log('Or update existing user:');
    console.log('─'.repeat(60));
    console.log(`UPDATE users SET password_hash = '${passwordHash}' WHERE username = '${username}';`);
    console.log('─'.repeat(60));
}

main().catch(console.error);
