from client.message_protocol import *

class Bot:

    TOKEN_A = "BOTA-3qPe-XNTk-BFhJ"
    TOKEN_B = "BOTB-3qPe-XNTk-BFhJ"

    def get_next_action(self, state: GameState) -> ActionBase | None:
        print(state)
        return None  # Placeholder for the bot's logic implementation

    
